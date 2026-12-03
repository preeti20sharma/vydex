from __future__ import annotations

import json
from collections.abc import Iterator
from typing import Any
from unittest import mock

import pytest
from django.core import mail
from django.core.cache import cache
from django.core.checks import run_checks
from django.test import override_settings
from rest_framework.test import APIClient

from apps.core import turnstile
from apps.support.models import AffiliateApplication, ContactRequest

pytestmark = pytest.mark.django_db

CONTACT = {
    "name": "Ada Example",
    "email": "ada@example.com",
    "company": "Example Academy",
    "topic": "demo",
    "message": "We host 400 lessons and want to stop account sharing.",
    "page": "/contact/",
    "turnstileToken": "token",
}
AFFILIATE = {
    "name": "Ben Example",
    "email": "ben@example.com",
    "website": "https://example.com",
    "audienceSize": "10k-100k",
    "promotion": "Reviews and tutorials for course creators.",
    "turnstileToken": "token",
}


@pytest.fixture(autouse=True)
def _clear_throttle() -> Iterator[None]:
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def passing_captcha() -> Iterator[mock.MagicMock]:
    with mock.patch("apps.support.views.verify_turnstile", return_value=True) as m:
        yield m


@override_settings(SITE_FORM_NOTIFY_EMAILS=["sales@example.com"])
def test_contact_request_is_saved_and_staff_notified(passing_captcha: mock.MagicMock) -> None:
    response = APIClient().post(
        "/api/site/contact/", CONTACT, format="json", HTTP_USER_AGENT="pytest"
    )
    assert response.status_code == 201, response.content
    item = ContactRequest.objects.get(pk=response.json()["id"])
    assert (item.topic, item.company, item.user_agent, item.page) == (
        "demo",
        "Example Academy",
        "pytest",
        "/contact/",
    )
    assert item.ip_address == "127.0.0.1"
    passing_captcha.assert_called_once_with("token", "127.0.0.1")
    assert len(mail.outbox) == 1
    assert mail.outbox[0].to == ["sales@example.com"]
    assert "Ada Example" in mail.outbox[0].subject
    assert "stop account sharing" in mail.outbox[0].body
    assert f"/admin/support/contactrequest/{item.pk}/change/" in mail.outbox[0].body


@override_settings(SITE_FORM_NOTIFY_EMAILS=[])
def test_no_email_without_recipients(passing_captcha: mock.MagicMock) -> None:
    assert APIClient().post("/api/site/contact/", CONTACT, format="json").status_code == 201
    assert mail.outbox == []


def test_affiliate_application_maps_camel_case(passing_captcha: mock.MagicMock) -> None:
    response = APIClient().post("/api/site/affiliate/", AFFILIATE, format="json")
    assert response.status_code == 201, response.content
    app = AffiliateApplication.objects.get()
    assert app.audience_size == "10k-100k"
    assert app.status == AffiliateApplication.Status.PENDING


def test_invalid_fields_use_the_error_shape(passing_captcha: mock.MagicMock) -> None:
    body = {**CONTACT, "email": "not-an-email", "topic": "nope", "message": ""}
    response = APIClient().post("/api/site/contact/", body, format="json")
    assert response.status_code == 400
    data = response.json()
    assert data["code"] == "invalid"
    assert {"email", "topic", "message"} <= set(data["details"])
    passing_captcha.assert_not_called()
    assert not ContactRequest.objects.exists()


def test_missing_token_is_a_field_error(passing_captcha: mock.MagicMock) -> None:
    body = {k: v for k, v in AFFILIATE.items() if k != "turnstileToken"}
    response = APIClient().post("/api/site/affiliate/", body, format="json")
    assert response.status_code == 400
    assert "turnstileToken" in response.json()["details"]


def test_failed_captcha_saves_nothing() -> None:
    with mock.patch("apps.support.views.verify_turnstile", return_value=False):
        response = APIClient().post("/api/site/contact/", CONTACT, format="json")
    assert response.status_code == 400
    assert response.json()["code"] == "captcha_failed"
    assert not ContactRequest.objects.exists()


def test_session_cookie_is_ignored(passing_captcha: mock.MagicMock) -> None:
    """The form endpoints skip session auth, so no CSRF token is needed even with a cookie set."""
    client = APIClient(enforce_csrf_checks=True)
    client.cookies["sessionid"] = "anything"
    assert client.post("/api/site/contact/", CONTACT, format="json").status_code == 201


def test_forms_are_throttled_per_ip(passing_captcha: mock.MagicMock) -> None:
    from apps.support.views import SiteFormThrottle

    with mock.patch.object(SiteFormThrottle, "THROTTLE_RATES", {"site_form": "2/hour"}):
        client = APIClient()
        codes = [
            client.post("/api/site/contact/", CONTACT, format="json").status_code for _ in range(3)
        ]
    assert codes == [201, 201, 429]


# ----------------------------------------------------------------------------- turnstile helper


class _Reply:
    def __init__(self, payload: dict[str, Any]) -> None:
        self.payload = payload

    def __enter__(self) -> _Reply:
        return self

    def __exit__(self, *exc: object) -> None:
        return None

    def read(self) -> bytes:
        return json.dumps(self.payload).encode()


@override_settings(TURNSTILE_SECRET_KEY="secret", DEBUG=False)
def test_turnstile_posts_secret_token_and_ip() -> None:
    with mock.patch.object(turnstile, "urlopen", return_value=_Reply({"success": True})) as urlopen:
        assert turnstile.verify_turnstile("tok", "203.0.113.9") is True
    request = urlopen.call_args.args[0]
    assert request.full_url == turnstile.VERIFY_URL
    assert request.data == b"secret=secret&response=tok&remoteip=203.0.113.9"


@override_settings(TURNSTILE_SECRET_KEY="secret", DEBUG=False)
def test_turnstile_rejection_and_network_errors_fail_closed() -> None:
    with mock.patch.object(turnstile, "urlopen", return_value=_Reply({"success": False})):
        assert turnstile.verify_turnstile("tok") is False
    with mock.patch.object(turnstile, "urlopen", side_effect=TimeoutError):
        assert turnstile.verify_turnstile("tok") is False
    assert turnstile.verify_turnstile("") is False


@pytest.mark.parametrize(("debug", "expected"), [(True, True), (False, False)])
def test_turnstile_without_secret_passes_only_in_debug(debug: bool, expected: bool) -> None:
    with (
        override_settings(TURNSTILE_SECRET_KEY="", DEBUG=debug),
        mock.patch.object(turnstile, "urlopen") as urlopen,
    ):
        assert turnstile.verify_turnstile("tok") is expected
    urlopen.assert_not_called()


def test_deploy_check_flags_missing_secret() -> None:
    with override_settings(TURNSTILE_SECRET_KEY=""):
        ids = {m.id for m in run_checks(include_deployment_checks=True)}
    assert "support.W001" in ids
    with override_settings(TURNSTILE_SECRET_KEY="set"):
        ids = {m.id for m in run_checks(include_deployment_checks=True)}
    assert "support.W001" not in ids
