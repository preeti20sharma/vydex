"""End-to-end auth through allauth's headless API, as the dashboard SPA calls it."""

from __future__ import annotations

import re
from collections.abc import Iterator
from typing import Any
from unittest import mock
from urllib.parse import unquote

import pytest
from allauth.account.models import EmailAddress
from allauth.mfa.totp.internal import auth as totp_auth
from allauth.mfa.totp.internal.auth import hotp_value
from django.core import mail
from django.core.cache import cache
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.factories import UserFactory
from apps.accounts.models import Membership, User
from apps.billing.models import Subscription
from apps.core.models import AuditLog
from apps.core.roles import Role
from apps.core.tenancy import tenant_context

pytestmark = pytest.mark.django_db

AUTH = "/api/auth/browser/v1"
PASSWORD = "a-strong-passphrase-42"


@pytest.fixture(autouse=True)
def _clear_rate_limits() -> Iterator[None]:
    cache.clear()
    yield
    cache.clear()


def signup(client: APIClient, email: str = "ada@example.com", **extra: object) -> Any:
    body = {"email": email, "password": PASSWORD, "name": "Ada Lovelace", "terms": True, **extra}
    return client.post(f"{AUTH}/auth/signup", body, format="json")


def emailed_code() -> str:
    match = re.search(r"confirmation code:\s+(\S+)", str(mail.outbox[-1].body))
    assert match, mail.outbox[-1].body
    return match.group(1)


def link_key(pattern: str) -> str:
    match = re.search(pattern + r"([^\s/]+)", str(mail.outbox[-1].body))
    assert match, mail.outbox[-1].body
    return unquote(match.group(1))  # the SPA route param arrives decoded


def verified_user(email: str = "bo@example.com") -> User:
    user: User = UserFactory.create(email=email, password=PASSWORD)
    EmailAddress.objects.create(user=user, email=email, verified=True, primary=True)
    return user


# ----------------------------------------------------------------------------- signup


def test_signup_creates_org_with_trial_and_asks_for_verification() -> None:
    client = APIClient()
    response = signup(client)
    # Mandatory verification: the account exists but the session is not signed in yet.
    assert response.status_code == 401
    flows = {f["id"]: f for f in response.json()["data"]["flows"]}
    assert flows["verify_email"]["is_pending"] is True

    user = User.objects.get(email="ada@example.com")
    assert user.full_name == "Ada Lovelace"
    assert user.trial_started_at is not None
    membership = Membership.objects.select_related("organization").get(user=user)
    assert membership.role == Role.OWNER
    assert membership.organization.name == "Ada's account"

    sub = Subscription.unscoped.get(organization=membership.organization)
    assert (sub.plan_id, sub.status, sub.bandwidth_gb, sub.max_videos) == (
        "trial",
        "trialing",
        5,
        4,
    )
    assert sub.excluded_features == ["fairplay"]
    assert 29 <= (sub.expires_at - timezone.now()).days <= 30
    with tenant_context(membership.organization):
        actions = set(AuditLog.objects.values_list("action", flat=True))
    assert {"org.created", "trial.started"} <= actions

    # The confirmation email carries a code to type into the open tab.
    assert re.fullmatch(r"[A-Z0-9]{4}-[A-Z0-9]{4}", emailed_code())
    assert "Please confirm that ada@example.com" in mail.outbox[-1].body


def test_signup_requires_terms_and_name() -> None:
    response = signup(APIClient(), terms=False, name="")
    assert response.status_code == 400
    params = {e.get("param") for e in response.json()["errors"]}
    assert {"terms", "name"} <= params
    assert not User.objects.exists()


def test_weak_password_is_refused() -> None:
    response = APIClient().post(
        f"{AUTH}/auth/signup",
        {"email": "x@example.com", "password": "short", "name": "X", "terms": True},
        format="json",
    )
    assert response.status_code == 400
    assert any(e.get("param") == "password" for e in response.json()["errors"])


def test_verify_email_signs_in_and_me_shows_the_trial() -> None:
    client = APIClient()
    signup(client)
    response = client.post(f"{AUTH}/auth/email/verify", {"key": emailed_code()}, format="json")
    assert response.status_code == 200, response.content
    assert response.json()["meta"]["is_authenticated"] is True

    me = client.get("/api/app/me/").json()
    assert me["user"]["email"] == "ada@example.com"
    assert me["active"]["organization"]["role"] == "owner"
    assert "manage_team" in me["active"]["capabilities"]
    assert me["active"]["subscription"]["is_trial"] is True
    assert me["active"]["subscription"]["days_left"] == 30


def test_verification_code_can_be_resent() -> None:
    client = APIClient()
    signup(client)
    first = emailed_code()
    mail.outbox.clear()
    cache.clear()  # resend is rate-limited to once a minute
    assert client.post(f"{AUTH}/auth/email/verify/resend").status_code == 200
    second = emailed_code()
    assert (
        client.post(f"{AUTH}/auth/email/verify", {"key": second}, format="json").status_code == 200
    )
    assert first  # the first code was issued too; only the latest one is accepted


def test_login_before_verification_is_pending() -> None:
    client = APIClient()
    signup(client)
    cache.clear()  # a minute later: signing in again sends a fresh code (rate-limited per minute)
    other = APIClient()
    response = other.post(
        f"{AUTH}/auth/login", {"email": "ada@example.com", "password": PASSWORD}, format="json"
    )
    assert response.status_code == 401
    assert any(
        f["id"] == "verify_email" and f.get("is_pending") for f in response.json()["data"]["flows"]
    )
    assert other.get("/api/app/me/").status_code in (401, 403)


def test_login_and_logout() -> None:
    verified_user()
    client = APIClient()
    bad = client.post(
        f"{AUTH}/auth/login", {"email": "bo@example.com", "password": "nope"}, format="json"
    )
    assert bad.status_code == 400
    ok = client.post(
        f"{AUTH}/auth/login", {"email": "bo@example.com", "password": PASSWORD}, format="json"
    )
    assert ok.status_code == 200
    assert client.get("/api/app/me/").status_code == 200
    assert client.delete(f"{AUTH}/auth/session").status_code == 401  # 401 = signed out
    assert client.get("/api/app/me/").status_code in (401, 403)


@override_settings(AXES_ENABLED=True, AXES_FAILURE_LIMIT=3)
def test_repeated_failures_lock_the_account_with_api_error_shape() -> None:
    verified_user()
    client = APIClient()
    for _ in range(3):
        client.post(
            f"{AUTH}/auth/login", {"email": "bo@example.com", "password": "wrong"}, format="json"
        )
    locked = client.post(
        f"{AUTH}/auth/login", {"email": "bo@example.com", "password": PASSWORD}, format="json"
    )
    assert locked.status_code == 429
    assert locked.json()["code"] == "locked_out"


def test_failed_logins_are_rate_limited_per_account_without_axes() -> None:
    """allauth's own limit (5 failures per 5 minutes per email) backs up the axes lockout."""
    verified_user()
    client = APIClient()
    for _ in range(5):
        failed = client.post(
            f"{AUTH}/auth/login", {"email": "bo@example.com", "password": "wrong"}, format="json"
        )
        assert failed.json()["errors"][0]["code"] != "too_many_login_attempts"
    # Now even the right password is refused for this email until the window passes.
    blocked = client.post(
        f"{AUTH}/auth/login", {"email": "bo@example.com", "password": PASSWORD}, format="json"
    )
    assert blocked.status_code == 400
    assert blocked.json()["errors"][0]["code"] == "too_many_login_attempts"


def test_password_reset_requests_are_rate_limited() -> None:
    verified_user()
    client = APIClient()
    codes = [
        client.post(
            f"{AUTH}/auth/password/request", {"email": "bo@example.com"}, format="json"
        ).status_code
        for _ in range(6)
    ]
    assert codes[:5] == [200] * 5
    assert codes[5] == 429


def test_signups_are_rate_limited_per_ip() -> None:
    client = APIClient()
    codes = [
        client.post(
            f"{AUTH}/auth/signup",
            {"email": f"new{i}@example.com", "password": PASSWORD, "name": "N"},
            format="json",
        ).status_code
        for i in range(21)
    ]
    assert 429 not in codes[:20]
    assert codes[20] == 429


def test_password_reset_by_email_link() -> None:
    verified_user()
    client = APIClient()
    assert (
        client.post(
            f"{AUTH}/auth/password/request", {"email": "bo@example.com"}, format="json"
        ).status_code
        == 200
    )
    key = link_key(r"/auth/reset-password/")
    new = "another-strong-passphrase-7"
    response = client.post(
        f"{AUTH}/auth/password/reset", {"key": key, "password": new}, format="json"
    )
    assert response.status_code in (200, 401)  # 401: reset done, sign in again
    login = APIClient().post(
        f"{AUTH}/auth/login", {"email": "bo@example.com", "password": new}, format="json"
    )
    assert login.status_code == 200


def test_password_reset_does_not_reveal_unknown_emails() -> None:
    response = APIClient().post(
        f"{AUTH}/auth/password/request", {"email": "nobody@example.com"}, format="json"
    )
    assert response.status_code == 200


def test_config_lists_no_providers_without_credentials() -> None:
    config = APIClient().get(f"{AUTH}/config").json()["data"]
    assert config["socialaccount"]["providers"] == []
    assert "totp" in config["mfa"]["supported_types"]


# ----------------------------------------------------------------------------- two-factor


def test_totp_setup_then_login_asks_for_a_code() -> None:
    user = verified_user()
    client = APIClient()
    client.post(f"{AUTH}/auth/login", {"email": user.email, "password": PASSWORD}, format="json")

    setup = client.get(f"{AUTH}/account/authenticators/totp")
    assert setup.status_code == 404  # not set up yet; the reply carries a fresh secret
    secret = setup.json()["meta"]["secret"]
    code = hotp_value(secret, int(timezone.now().timestamp()) // 30)
    activate = client.post(
        f"{AUTH}/account/authenticators/totp", {"code": f"{code:06d}"}, format="json"
    )
    assert activate.status_code in (200, 401), activate.content  # 401 = reauthentication needed
    if activate.status_code == 401:
        client.post(f"{AUTH}/auth/reauthenticate", {"password": PASSWORD}, format="json")
        activate = client.post(
            f"{AUTH}/account/authenticators/totp", {"code": f"{code:06d}"}, format="json"
        )
    assert activate.status_code == 200, activate.content

    fresh = APIClient()
    step1 = fresh.post(
        f"{AUTH}/auth/login", {"email": user.email, "password": PASSWORD}, format="json"
    )
    assert step1.status_code == 401
    assert any(
        f["id"] == "mfa_authenticate" and f.get("is_pending") for f in step1.json()["data"]["flows"]
    )
    assert fresh.get("/api/app/me/").status_code in (401, 403)

    wrong = fresh.post(f"{AUTH}/auth/2fa/authenticate", {"code": "000000"}, format="json")
    assert wrong.status_code == 400
    # 30 seconds later: a new code (the activation code cannot be replayed).
    later = int(timezone.now().timestamp()) // 30 + 1
    with mock.patch.object(totp_auth, "yield_hotp_counters_from_time", return_value=iter([later])):
        step2 = fresh.post(
            f"{AUTH}/auth/2fa/authenticate",
            {"code": f"{hotp_value(secret, later):06d}"},
            format="json",
        )
    assert step2.status_code == 200, step2.content
    assert fresh.get("/api/app/me/").status_code == 200


def test_sign_in_password_and_two_factor_changes_are_audit_logged(
    django_capture_on_commit_callbacks: Any,
) -> None:
    from apps.accounts.factories import OrganizationFactory

    user = verified_user()
    org = OrganizationFactory.create()
    Membership.objects.create(organization=org, user=user, role=Role.OWNER)
    client = APIClient()
    client.post(f"{AUTH}/auth/login", {"email": user.email, "password": PASSWORD}, format="json")
    changed = client.post(
        f"{AUTH}/account/password/change",
        {"current_password": PASSWORD, "new_password": "another-strong-passphrase-7"},
        format="json",
    )
    assert changed.status_code == 200, changed.content
    setup = client.get(f"{AUTH}/account/authenticators/totp")
    secret = setup.json()["meta"]["secret"]
    code = hotp_value(secret, int(timezone.now().timestamp()) // 30)
    with django_capture_on_commit_callbacks(execute=True):
        added = client.post(
            f"{AUTH}/account/authenticators/totp", {"code": f"{code:06d}"}, format="json"
        )
    if added.status_code == 401:
        client.post(
            f"{AUTH}/auth/reauthenticate",
            {"password": "another-strong-passphrase-7"},
            format="json",
        )
        with django_capture_on_commit_callbacks(execute=True):  # allauth signals on commit
            added = client.post(
                f"{AUTH}/account/authenticators/totp", {"code": f"{code:06d}"}, format="json"
            )
    assert added.status_code == 200, added.content
    actions = set(AuditLog.unscoped.filter(organization=org).values_list("action", flat=True))
    assert {"auth.signed_in", "auth.password_changed", "auth.mfa_added"} <= actions
    entry = AuditLog.unscoped.filter(organization=org, action="auth.signed_in").first()
    assert entry is not None
    assert entry.actor == user
    assert entry.ip_address
