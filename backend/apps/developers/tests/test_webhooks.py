"""Webhooks: Standard Webhooks signing, delivery and retries, SSRF refusal, event emission,
auto-disable, and the dashboard API."""

from __future__ import annotations

import json
from collections.abc import Callable
from datetime import timedelta
from typing import Any, cast

import pytest
import requests
import responses
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import Organization, User
from apps.core.models import AuditLog
from apps.core.roles import Role
from apps.core.tenancy import tenant_context
from apps.developers import webhooks
from apps.developers.models import DeliveryStatus, Webhook, WebhookDelivery
from apps.videos import pipeline, services
from apps.videos.models import Subtitle, Video, VideoStatus

pytestmark = pytest.mark.django_db
URL = "https://hooks.example.com/vs"
APP = "/api/app/developers/"


def make_hook(
    org: Organization, events: list[str] | None = None, url: str = URL
) -> tuple[Webhook, str]:
    return webhooks.create_webhook(org, url=url, events=events or list(webhooks.EVENTS))


@pytest.fixture
def emit_now(django_capture_on_commit_callbacks: Callable[..., Any]) -> Callable[..., Any]:
    """``webhooks.emit`` with its deliveries sent at once (as after a real commit)."""

    def _emit(*args: Any, **kwargs: Any) -> list[WebhookDelivery]:
        with django_capture_on_commit_callbacks(execute=True):
            return webhooks.emit(*args, **kwargs)

    return _emit


def sent(index: int) -> tuple[dict[str, str], bytes]:
    """Headers and raw body of the ``index``-th request ``responses`` captured."""
    request = responses.calls[index].request
    body = request.body or b""
    raw = body.encode() if isinstance(body, str) else cast(bytes, body)
    return {k: str(v) for k, v in request.headers.items()}, raw


def make_video(org: Organization, **fields: Any) -> Video:
    fields.setdefault("status", VideoStatus.READY)
    return Video.unscoped.create(organization=org, title="Lesson", duration=60, **fields)


# ----------------------------------------------------------------------------- signing


def test_signature_matches_the_standard_webhooks_test_vector() -> None:
    secret = "whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw"
    body = b'{"test": 2432232314}'
    signature = webhooks.sign(secret, "msg_p5jXN8AQM9LWM0D4loKWxJek", 1614265330, body)
    assert signature == "v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE="
    headers = {
        "webhook-id": "msg_p5jXN8AQM9LWM0D4loKWxJek",
        "webhook-timestamp": "1614265330",
        "webhook-signature": f"v1,bogus {signature}",
    }
    assert webhooks.verify(secret, headers, body, now=1614265330 + 10)
    assert not webhooks.verify(secret, headers, body + b" ", now=1614265330)
    assert not webhooks.verify(secret, headers, body, now=1614265330 + 3600)  # too old
    assert not webhooks.verify(webhooks.new_secret(), headers, body, now=1614265330)


def test_new_secrets_look_like_whsec() -> None:
    secret = webhooks.new_secret()
    assert secret.startswith("whsec_")
    assert len(secret) > 40
    assert secret != webhooks.new_secret()


# ----------------------------------------------------------------------------- delivery


@responses.activate
def test_delivery_is_signed_and_recorded(org: Organization, emit_now: Callable[..., Any]) -> None:
    hook, secret = make_hook(org)
    responses.post(URL, json={"ok": True}, status=200)
    [delivery] = emit_now(org.pk, "live:started", {"streamId": "s1"})
    delivery.refresh_from_db()
    assert delivery.status == DeliveryStatus.SUCCEEDED
    assert (delivery.attempts, delivery.response_code) == (1, 200)
    assert delivery.response_body == '{"ok": true}'
    assert delivery.duration_ms is not None
    assert delivery.next_attempt_at is None

    headers, raw = sent(0)
    assert headers["webhook-id"] == delivery.message_id
    assert headers["Content-Type"] == "application/json"
    assert webhooks.verify(secret, headers, raw)
    body = json.loads(raw)
    assert body["hookId"] == hook.pk
    assert body["event"] == "live:started"
    assert body["payload"] == {"streamId": "s1"}
    assert isinstance(body["time"], int)
    hook.refresh_from_db()
    assert hook.last_success_at is not None
    assert hook.consecutive_failures == 0


@responses.activate
def test_failures_back_off_exponentially_for_24_hours(
    org: Organization, emit_now: Callable[..., Any]
) -> None:
    hook, _ = make_hook(org)
    responses.post(URL, body="nope", status=503)
    [delivery] = emit_now(org.pk, "video:ready", {"id": "x"})
    delivery.refresh_from_db()
    assert delivery.status == DeliveryStatus.PENDING
    assert (delivery.attempts, delivery.response_code, delivery.response_body) == (1, 503, "nope")
    first_wait = (delivery.next_attempt_at - delivery.last_attempt_at).total_seconds()
    assert 27 <= first_wait <= 33

    # Nothing is due yet; then Beat sends it once its time comes.
    assert webhooks.queue_due() == 0
    later = delivery.next_attempt_at + timedelta(seconds=1)
    assert webhooks.queue_due(now=later) == 1
    delivery.refresh_from_db()
    assert delivery.attempts == 2
    second_wait = (delivery.next_attempt_at - delivery.last_attempt_at).total_seconds()
    assert 54 <= second_wait <= 66

    # The delays keep doubling up to 6 hours, and give up once 24 hours have passed.
    for attempts, minutes in [(3, 2), (4, 4), (5, 8), (11, 360), (30, 360)]:
        assert 0.9 * minutes * 60 <= webhooks.retry_delay(attempts) <= 1.1 * minutes * 60
    WebhookDelivery.unscoped.filter(pk=delivery.pk).update(
        created_at=timezone.now() - timedelta(hours=23, minutes=59)
    )
    webhooks.attempt(delivery.pk, now=timezone.now())
    delivery.refresh_from_db()
    assert delivery.status == DeliveryStatus.FAILED
    assert delivery.next_attempt_at is None
    hook.refresh_from_db()
    assert hook.consecutive_failures == 3
    assert hook.failing_since is not None


@responses.activate
def test_redirects_are_not_followed_and_timeouts_fail(
    org: Organization, emit_now: Callable[..., Any]
) -> None:
    make_hook(org)
    responses.post(URL, status=302, headers={"Location": "http://169.254.169.254/"})
    [delivery] = emit_now(org.pk, "video:ready", {})
    delivery.refresh_from_db()
    assert delivery.response_code == 302
    assert delivery.status == DeliveryStatus.PENDING
    assert len(responses.calls) == 1

    responses.replace(responses.POST, URL, body=requests.Timeout())
    [slow] = emit_now(org.pk, "video:ready", {})
    slow.refresh_from_db()
    assert slow.error == "Timed out."
    assert slow.response_code is None


@responses.activate
def test_large_responses_are_truncated(org: Organization, emit_now: Callable[..., Any]) -> None:
    make_hook(org)
    responses.post(URL, body="x" * 10_000, status=200)
    [delivery] = emit_now(org.pk, "video:ready", {})
    delivery.refresh_from_db()
    assert len(delivery.response_body) == WebhookDelivery.RESPONSE_BODY_LIMIT


def test_ssrf_urls_are_refused(settings: Any) -> None:
    settings.DEBUG = False
    for url, code in [
        ("http://hooks.example.com/x", "https_required"),
        ("https://localhost/x", "private_address"),
        ("https://127.0.0.1/x", "private_address"),
        ("https://[::1]/x", "private_address"),
        ("https://169.254.169.254/latest/meta-data", "private_address"),
        ("https://metadata.example.com/x", "private_address"),
        ("https://internal.example.com/x", "private_address"),
        ("https://user:pw@hooks.example.com/x", "invalid_url"),
        ("https://hooks.example.com:25/x", "invalid_url"),
        ("ftp://hooks.example.com/x", "invalid_url"),
    ]:
        with pytest.raises(webhooks.WebhookError) as caught:
            webhooks.check_url(url)
        assert caught.value.code == code, url
    webhooks.check_url("https://hooks.example.com:8443/x")


def test_plain_http_to_localhost_only_while_debugging(settings: Any) -> None:
    settings.DEBUG = True
    webhooks.check_url("http://localhost:4000/hooks")
    webhooks.check_url("http://127.0.0.1:4000/hooks")
    with pytest.raises(webhooks.WebhookError):
        webhooks.check_url("http://hooks.example.com/x")
    settings.DEBUG = False
    with pytest.raises(webhooks.WebhookError):
        webhooks.check_url("http://localhost:4000/hooks")


@responses.activate
def test_delivery_rechecks_the_address(
    org: Organization, fake_dns: dict[str, str], emit_now: Callable[..., Any]
) -> None:
    make_hook(org)
    responses.post(URL, status=200)
    fake_dns["hooks.example.com"] = "10.9.8.7"  # DNS now points inside
    [delivery] = emit_now(org.pk, "video:ready", {})
    delivery.refresh_from_db()
    assert delivery.status == DeliveryStatus.PENDING
    assert "public internet address" in delivery.error
    assert len(responses.calls) == 0


def test_connected_address_is_checked_too() -> None:
    class FakeSocket:
        closed = False

        def __init__(self, peer: str) -> None:
            self.peer = peer

        def getpeername(self) -> tuple[str, int]:
            return (self.peer, 443)

        def close(self) -> None:
            self.closed = True

    webhooks._check_peer(FakeSocket("93.184.215.14"))
    private = FakeSocket("192.168.1.10")
    with pytest.raises(webhooks.UnsafeAddress):
        webhooks._check_peer(private)
    assert private.closed
    adapter = webhooks.GuardedAdapter()
    pools = adapter.poolmanager.pool_classes_by_scheme
    https_pool: Any = pools["https"]
    assert https_pool.ConnectionCls is webhooks._GuardedHTTPSConnection


@responses.activate
def test_rotation_signs_with_both_secrets_for_a_day(
    org: Organization, emit_now: Callable[..., Any]
) -> None:
    hook, old = make_hook(org)
    new = webhooks.rotate_secret(hook)
    responses.post(URL, status=204)
    emit_now(org.pk, "video:ready", {})
    headers, raw = sent(0)
    assert len(headers["webhook-signature"].split()) == 2
    assert webhooks.verify(new, headers, raw)
    assert webhooks.verify(old, headers, raw)
    Webhook.unscoped.filter(pk=hook.pk).update(
        previous_secret_expires_at=timezone.now() - timedelta(seconds=1)
    )
    emit_now(org.pk, "video:ready", {})
    later, _ = sent(1)
    assert len(later["webhook-signature"].split()) == 1
    assert AuditLog.unscoped.filter(action="webhook.secret_rotated").exists()


@responses.activate
def test_endpoint_failing_for_days_is_disabled(
    org: Organization, emit_now: Callable[..., Any]
) -> None:
    hook, _ = make_hook(org)
    Webhook.unscoped.filter(pk=hook.pk).update(
        consecutive_failures=40, failing_since=timezone.now() - timedelta(days=6)
    )
    responses.post(URL, status=500)
    [delivery] = emit_now(org.pk, "video:ready", {})
    hook.refresh_from_db()
    assert not hook.active
    assert hook.disabled_at is not None
    assert "5 days" in hook.disabled_reason
    entry = AuditLog.unscoped.get(action="webhook.auto_disabled")
    assert entry.target_id == str(hook.pk)
    # Pending retries stop, and no new events are queued for it.
    webhooks.attempt(delivery.pk)
    delivery.refresh_from_db()
    assert delivery.status == DeliveryStatus.FAILED
    assert emit_now(org.pk, "video:ready", {}) == []


@responses.activate
def test_success_resets_the_failure_streak(org: Organization, emit_now: Callable[..., Any]) -> None:
    hook, _ = make_hook(org)
    Webhook.unscoped.filter(pk=hook.pk).update(
        consecutive_failures=3, failing_since=timezone.now() - timedelta(hours=1)
    )
    responses.post(URL, status=200)
    emit_now(org.pk, "video:ready", {})
    hook.refresh_from_db()
    assert (hook.consecutive_failures, hook.failing_since) == (0, None)


# ----------------------------------------------------------------------------- emission


def test_only_subscribed_active_endpoints_get_events(
    org: Organization, other_org: Organization, capture_deliveries: list[int]
) -> None:
    ready_only, _ = make_hook(org, ["video:ready"])
    everything, _ = make_hook(org)
    Webhook.unscoped.create(
        organization=org, url=URL, events=["video:ready"], secret_encrypted="x", active=False
    )
    rival, _ = make_hook(other_org)
    sent = webhooks.emit(org.pk, "video:ready", {})
    assert {d.webhook_id for d in sent} == {ready_only.pk, everything.pk}
    assert {d.webhook_id for d in webhooks.emit(org.pk, "video:error", {})} == {everything.pk}
    assert not WebhookDelivery.unscoped.filter(webhook=rival).exists()
    with pytest.raises(ValueError, match="Unknown webhook event"):
        webhooks.emit(org.pk, "video:exploded", {})


def test_video_events_from_the_services(
    plan: Organization,
    s3: Any,
    capture_deliveries: list[int],
    django_capture_on_commit_callbacks: Callable[..., Any],
) -> None:
    make_hook(plan)
    video = make_video(plan, status=VideoStatus.PROCESSING)
    with django_capture_on_commit_callbacks(execute=True):
        services.update_video(video, {"title": "Renamed"})
    with django_capture_on_commit_callbacks(execute=True):
        pipeline.mark_failed(video.pk, video.version, RuntimeError("boom"))
    from apps.playback.services import create_subtitle

    with django_capture_on_commit_callbacks(execute=True):
        create_subtitle(
            video,
            language="en",
            label="English",
            source=Subtitle.Source.MANUAL,
            cues=[{"start": 0, "end": 1, "text": "Hi"}],
        )
    with django_capture_on_commit_callbacks(execute=True):
        services.trash([video], None)

    rows = list(WebhookDelivery.unscoped.order_by("pk"))
    assert [d.event for d in rows] == [
        "video:updated",
        "video:error",
        "caption:uploaded",
        "video:deleted",
    ]
    assert capture_deliveries == [d.pk for d in rows]
    updated = rows[0].payload
    assert set(updated) == {"hookId", "event", "time", "payload"}
    assert updated["payload"]["title"] == "Renamed"
    assert updated["payload"]["id"] == video.public_id
    assert rows[1].payload["payload"]["error"]["code"] == "processing_failed"
    assert rows[2].payload["payload"]["caption"]["language"] == "en"


def test_pipeline_emits_uploaded_processing_ready(
    plan: Organization,
    s3: Any,
    fake_tools: Any,
    capture_deliveries: list[int],
    owner_client: APIClient,
    django_capture_on_commit_callbacks: Callable[..., Any],
) -> None:
    from apps.videos.tests.test_uploads import upload

    make_hook(plan, ["video:uploaded", "video:processing", "video:ready", "poster:uploaded"])
    with django_capture_on_commit_callbacks(execute=True):
        video_id = upload(owner_client).json()["id"]
    events = list(WebhookDelivery.unscoped.order_by("pk").values_list("event", flat=True))
    assert events == ["video:uploaded", "video:processing", "video:ready"]
    ready = WebhookDelivery.unscoped.get(event="video:ready").payload["payload"]
    assert ready["id"] == video_id
    assert ready["status"] == "ready"
    assert ready["length"] == 20.0
    assert ready["posters"]
    assert ready["posters"][0]["width"] == 1280


def test_events_wait_for_the_commit(
    plan: Organization,
    capture_deliveries: list[int],
    django_capture_on_commit_callbacks: Callable[..., Any],
) -> None:
    make_hook(plan)
    video = make_video(plan)
    with django_capture_on_commit_callbacks(execute=False) as callbacks:
        services.update_video(video, {"title": "Later"})
    assert not WebhookDelivery.unscoped.exists()
    for callback in callbacks:
        callback()
    assert WebhookDelivery.unscoped.get().event == "video:updated"


def test_nobody_listening_costs_nothing(
    plan: Organization,
    capture_deliveries: list[int],
    django_capture_on_commit_callbacks: Callable[..., Any],
) -> None:
    make_hook(plan, ["video:ready"])
    video = make_video(plan)
    with django_capture_on_commit_callbacks(execute=True):
        services.update_video(video, {"title": "Quiet"})
    assert not WebhookDelivery.unscoped.exists()


def test_caption_generated_event(
    plan: Organization,
    s3: Any,
    capture_deliveries: list[int],
    monkeypatch: pytest.MonkeyPatch,
    django_capture_on_commit_callbacks: Callable[..., Any],
) -> None:
    from workers import captions as worker

    make_hook(plan, ["caption:generated"])
    video = make_video(plan, source_key="orgs/x/source.mp4")
    subtitle = Subtitle.unscoped.create(
        organization=plan, video=video, language="auto-1", label="Auto",
        source=Subtitle.Source.AI, status=Subtitle.Status.PROCESSING,
    )  # fmt: skip

    class Segment:
        start, end, text = 0.0, 2.0, "Hello"

    class Model:
        def transcribe(self, *args: Any, **kwargs: Any) -> Any:
            return [Segment()], type("Info", (), {"language": "en"})()

    monkeypatch.setattr(worker, "_model", lambda: Model())
    monkeypatch.setattr(worker, "run", lambda *a, **k: "")
    with django_capture_on_commit_callbacks(execute=True):
        worker.transcribe(subtitle.pk, "auto")
    delivery = WebhookDelivery.unscoped.get()
    assert delivery.event == "caption:generated"
    assert delivery.payload["payload"]["caption"]["language"] == "en"


# ----------------------------------------------------------------------------- dashboard API


@responses.activate
def test_dashboard_webhook_lifecycle(owner_client: APIClient, org: Organization) -> None:
    created = owner_client.post(
        f"{APP}webhooks/",
        {"url": URL, "events": ["video:ready"], "description": "LMS"},
        format="json",
    )
    assert created.status_code == 201, created.content
    body = created.json()
    assert body["secret"].startswith("whsec_")
    hook_id = body["webhook"]["id"]
    assert owner_client.get(f"{APP}webhooks/").json()[0]["id"] == hook_id
    assert "secret" not in owner_client.get(f"{APP}webhooks/{hook_id}/").json()

    patched = owner_client.patch(
        f"{APP}webhooks/{hook_id}/", {"events": ["video:ready", "video:error"]}, format="json"
    )
    assert patched.json()["events"] == ["video:ready", "video:error"]
    refused = owner_client.patch(
        f"{APP}webhooks/{hook_id}/", {"url": "http://x.example.com"}, format="json"
    )
    assert refused.json()["code"] == "https_required"

    rotated = owner_client.post(f"{APP}webhooks/{hook_id}/rotate-secret/").json()
    assert rotated["secret"].startswith("whsec_")
    assert rotated["previous_secret_expires_at"]

    responses.post(URL, status=500)
    test = owner_client.post(
        f"{APP}webhooks/{hook_id}/test/", {"event": "video:error"}, format="json"
    )
    assert test.status_code == 200
    result = test.json()
    assert (result["status"], result["is_test"], result["response_code"]) == ("failed", True, 500)
    assert result["payload"]["test"] is True

    responses.replace(responses.POST, URL, status=200)
    retried = owner_client.post(f"{APP}webhook-deliveries/{result['id']}/retry/").json()
    assert retried["status"] == "succeeded"
    assert retried["message_id"] == result["message_id"]
    again = owner_client.post(f"{APP}webhook-deliveries/{result['id']}/retry/")
    assert again.status_code == 409
    replayed = owner_client.post(f"{APP}webhook-deliveries/{result['id']}/replay/")
    assert replayed.status_code == 201
    assert replayed.json()["message_id"] != result["message_id"]
    assert replayed.json()["replay_of"] == result["id"]

    page = owner_client.get(f"{APP}webhook-deliveries/?webhook={hook_id}").json()
    assert page["count"] == 2
    assert owner_client.get(f"{APP}webhook-deliveries/?status=failed").json()["count"] == 0
    assert owner_client.get(f"{APP}webhook-deliveries/?event=video:error").json()["count"] == 2
    assert owner_client.get(f"{APP}webhook-deliveries/?event=video:ready").json()["count"] == 0
    detail = owner_client.get(f"{APP}webhook-deliveries/{result['id']}/").json()
    assert "payload" in detail
    assert "response_body" in detail

    events = owner_client.get(f"{APP}webhook-events/").json()
    assert {e["name"] for e in events} == set(webhooks.EVENTS)

    assert owner_client.delete(f"{APP}webhooks/{hook_id}/").status_code == 204
    actions = set(AuditLog.unscoped.values_list("action", flat=True))
    assert {
        "webhook.created",
        "webhook.updated",
        "webhook.secret_rotated",
        "webhook.deleted",
    } <= actions


def test_dashboard_webhooks_need_developer_rights_and_are_scoped(
    owner_client: APIClient,
    org: Organization,
    other_org: Organization,
    make_member: Callable[..., User],
) -> None:
    hook, _ = make_hook(org)
    delivery = WebhookDelivery.unscoped.create(
        organization=org, webhook=hook, message_id="msg_1", event="video:ready", payload={}
    )
    uploader = APIClient()
    uploader.force_login(make_member(org, Role.UPLOADER))
    assert uploader.get(f"{APP}webhooks/").status_code == 403
    assert uploader.get(f"{APP}webhook-deliveries/").status_code == 403

    rival = APIClient()
    rival.force_login(make_member(other_org, Role.OWNER))
    assert rival.get(f"{APP}webhooks/").json() == []
    assert rival.get(f"{APP}webhook-deliveries/").json()["count"] == 0
    for method, path in [
        ("get", f"webhooks/{hook.pk}/"),
        ("patch", f"webhooks/{hook.pk}/"),
        ("delete", f"webhooks/{hook.pk}/"),
        ("post", f"webhooks/{hook.pk}/rotate-secret/"),
        ("post", f"webhooks/{hook.pk}/test/"),
        ("get", f"webhook-deliveries/{delivery.pk}/"),
        ("post", f"webhook-deliveries/{delivery.pk}/retry/"),
        ("post", f"webhook-deliveries/{delivery.pk}/replay/"),
    ]:
        response = getattr(rival, method)(f"{APP}{path}", {}, format="json")
        assert response.status_code == 404, (method, path, response.content)
    assert Webhook.unscoped.filter(pk=hook.pk).exists()


def test_webhook_limit(org: Organization) -> None:
    with tenant_context(org):
        for i in range(Webhook.MAX_PER_ORG):
            Webhook.objects.create(url=f"{URL}/{i}", events=["video:ready"], secret_encrypted="x")
    with pytest.raises(webhooks.WebhookError) as caught:
        make_hook(org)
    assert caught.value.code == "webhook_limit"


@override_settings(DEBUG=True)
@responses.activate
def test_local_http_endpoint_while_debugging(
    org: Organization, emit_now: Callable[..., Any]
) -> None:
    make_hook(org, url="http://localhost:4000/hooks")
    responses.post("http://localhost:4000/hooks", status=200)
    [delivery] = emit_now(org.pk, "video:ready", {})
    delivery.refresh_from_db()
    assert delivery.status == DeliveryStatus.SUCCEEDED
