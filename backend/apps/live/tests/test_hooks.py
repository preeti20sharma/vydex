"""MediaMTX's auth hook, the ready / not-ready state machine, transcoder stats, webhooks."""

from __future__ import annotations

from collections.abc import Callable
from datetime import timedelta
from typing import Any
from unittest import mock

import pytest
from django.test import override_settings
from django.utils import timezone

from apps.accounts.models import Organization
from apps.billing.models import Subscription
from apps.developers import webhooks
from apps.developers.models import WebhookDelivery
from apps.license.keys import unwrap
from apps.license.models import ContentKey
from apps.live import services
from apps.live.models import LiveSession, LiveStatus, LiveStream

from .conftest import SOURCE, go_live

pytestmark = pytest.mark.django_db
Hook = Callable[..., Any]


def publish(stream: LiveStream, key: str, **extra: Any) -> dict[str, Any]:
    return {
        "user": "",
        "password": "",
        "token": "",
        "ip": "198.51.100.20",
        "action": "publish",
        "path": stream.path,
        "protocol": "rtmp",
        "id": "conn-1",
        "query": f"key={key}",
        **extra,
    }


# ----------------------------------------------------------------------------- auth


def test_auth_hook_accepts_the_stream_key(hook: Hook, stream: LiveStream, stream_key: str) -> None:
    assert hook("auth", publish(stream, stream_key)).status_code == 200
    # SRT sends the key as the password part of the stream id.
    srt = publish(stream, "", password=stream_key, query="", protocol="srt")
    assert hook("auth", srt).status_code == 200


def test_auth_hook_refuses_bad_keys_and_unknown_paths(
    hook: Hook, stream: LiveStream, stream_key: str
) -> None:
    assert hook("auth", publish(stream, "lsk_wrong")).json()["code"] == "bad_key"
    assert hook("auth", publish(stream, "")).status_code == 403
    other = publish(stream, stream_key, path="live/" + "0" * 32)
    assert hook("auth", other).json()["code"] == "unknown_stream"
    assert hook("auth", publish(stream, stream_key, path="other/x")).status_code == 403


def test_auth_hook_needs_the_secret(hook: Hook, stream: LiveStream, stream_key: str) -> None:
    assert hook("auth", publish(stream, stream_key), secret="nope").status_code == 401
    with override_settings(LIVE_HOOK_SECRET=""):
        assert hook("auth", publish(stream, stream_key), secret="").status_code == 401


def test_auth_hook_refuses_a_plan_without_live(
    hook: Hook, stream: LiveStream, stream_key: str
) -> None:
    Subscription.unscoped.filter(organization=stream.organization).update(
        status=Subscription.Status.EXPIRED
    )
    from django.core.cache import cache

    cache.clear()
    assert hook("auth", publish(stream, stream_key)).json()["code"] == "plan_inactive"


def test_auth_hook_refuses_scheduled_and_ended_streams(
    hook: Hook, stream: LiveStream, stream_key: str
) -> None:
    services.update_stream(stream, {"scheduled_at": timezone.now() + timedelta(days=1)})
    assert hook("auth", publish(stream, stream_key)).json()["code"] == "scheduled"
    services.start_stream(stream)
    assert hook("auth", publish(stream, stream_key)).status_code == 200
    services.stop_stream(stream)
    assert hook("auth", publish(stream, stream_key)).json()["code"] == "ended"


def test_an_encoder_that_dropped_may_reconnect_within_the_grace(
    hook: Hook, stream: LiveStream, stream_key: str
) -> None:
    go_live(stream)
    services.on_not_ready(stream.path, "conn-1")
    stream.refresh_from_db()
    assert stream.status == LiveStatus.ENDED
    assert stream.end_reason == "disconnected"
    assert hook("auth", publish(stream, stream_key)).status_code == 200
    LiveStream.unscoped.filter(pk=stream.pk).update(ended_at=timezone.now() - timedelta(hours=1))
    assert hook("auth", publish(stream, stream_key)).json()["code"] == "ended"


def test_auth_hook_reads_only_from_inside(hook: Hook, stream: LiveStream) -> None:
    read = {"action": "read", "path": stream.path, "ip": "127.0.0.1", "protocol": "rtsp"}
    assert hook("auth", read).status_code == 200
    assert hook("auth", {**read, "ip": "203.0.113.9"}).json()["code"] == "read_refused"
    with override_settings(LIVE_INTERNAL_READS=False):
        assert hook("auth", read).status_code == 403
    assert hook("auth", {**read, "action": "api"}).status_code == 403


def test_auth_hook_refuses_sample_streams(hook: Hook, stream: LiveStream, stream_key: str) -> None:
    LiveStream.unscoped.filter(pk=stream.pk).update(is_sample=True)
    assert hook("auth", publish(stream, stream_key)).json()["code"] == "sample_stream"


def test_hooks_only_accept_post(stream: LiveStream) -> None:
    from rest_framework.test import APIClient

    assert APIClient().get("/internal/live/auth").status_code == 405


# ----------------------------------------------------------------------------- state machine


def test_ready_starts_a_broadcast_and_returns_the_job(hook: Hook, stream: LiveStream) -> None:
    body = {"path": stream.path, "sourceId": "c1", "sourceType": "rtmpConn", "source": SOURCE}
    response = hook("ready", body)
    assert response.status_code == 200
    job = response.json()
    stream.refresh_from_db()
    session = LiveSession.unscoped.get(pk=job["session"])
    assert stream.status == LiveStatus.LIVE
    assert stream.started_at is not None
    assert session.status == LiveSession.Status.ACTIVE
    assert session.transcoder_runs == 1
    assert job["run"] == 1
    assert job["output"]["prefix"] == f"live/{stream.pk}/{session.pk}/"
    assert [r["name"] for r in job["renditions"]] == ["1080p", "720p", "480p", "360p"]
    assert job["segmentSeconds"] == 4
    assert job["lowLatency"] is False
    assert job["playlistSize"] == stream.dvr_window // 4  # DVR on: the whole window
    row = ContentKey.unscoped.get(live_session=session)
    assert job["key"]["kid"] == row.kid
    assert job["key"]["iv"] == row.iv
    assert bytes.fromhex(job["key"]["key"]) == unwrap(row.encrypted_key, row.wrapping)
    assert job["key"]["uri"] == f"http://testserver/license/v1/keys/{row.kid}"
    assert row.video_id is None


def test_ready_again_resumes_the_same_broadcast(stream: LiveStream) -> None:
    first, job1 = go_live(stream, "c1")
    again, job2 = go_live(stream, "c1")
    assert again.pk == first.pk
    assert job2["run"] == 2
    assert job2["key"] == job1["key"]
    assert LiveSession.unscoped.filter(stream=stream).count() == 1


def test_a_new_publisher_replaces_the_broadcast(stream: LiveStream) -> None:
    first, _ = go_live(stream, "c1")
    second, job = go_live(stream, "c2")
    first.refresh_from_db()
    assert second.pk != first.pk
    assert job["run"] == 1
    assert first.status == LiveSession.Status.ENDED
    assert first.end_reason == "replaced"
    stream.refresh_from_db()
    assert stream.status == LiveStatus.LIVE
    # A late not-ready for the replaced publisher changes nothing.
    assert services.on_not_ready(stream.path, "c1") is False
    assert services.on_not_ready(stream.path, "c2") is True


def test_not_ready_ends_the_broadcast_and_queues_the_recording(
    hook: Hook, stream: LiveStream, django_capture_on_commit_callbacks: Any
) -> None:
    session, _ = go_live(stream)
    assert session.record is True  # the trial includes recording
    with (
        mock.patch("workers.live.record_session.apply_async") as queued,
        django_capture_on_commit_callbacks(execute=True),
    ):
        response = hook("not-ready", {"path": stream.path, "sourceId": "conn-1"})
    assert response.json() == {"ended": True}
    session.refresh_from_db()
    stream.refresh_from_db()
    assert session.status == LiveSession.Status.ENDED
    assert session.end_reason == "disconnected"
    assert session.recording_status == LiveSession.Recording.PENDING
    assert stream.status == LiveStatus.ENDED
    assert stream.ended_at is not None
    queued.assert_called_once_with(args=(session.pk,), countdown=10)
    assert hook("not-ready", {"path": stream.path}).json() == {"ended": False}


def test_ready_for_an_unknown_path_is_404(hook: Hook) -> None:
    assert hook("ready", {"path": "live/" + "f" * 32}).status_code == 404


def test_low_latency_and_no_dvr_shape_the_job(stream: LiveStream) -> None:
    services.update_stream(stream, {"latency_mode": "low", "dvr_enabled": False})
    _, job = go_live(stream, source={**SOURCE, "width": 1280, "height": 720, "hasAudio": False})
    assert job["segmentSeconds"] == 1
    assert job["lowLatency"] is True
    assert job["playlistSize"] == 30
    assert job["hasAudio"] is False
    assert [r["name"] for r in job["renditions"]] == ["720p", "480p", "360p"]


def test_live_settings_are_locked_while_live(stream: LiveStream) -> None:
    from apps.core.exceptions import ServiceError

    go_live(stream)
    with pytest.raises(ServiceError) as exc:
        services.update_stream(stream, {"latency_mode": "low"})
    assert exc.value.status_code == 409
    services.update_stream(stream, {"title": "Renamed while live"})


def test_stop_kicks_the_publisher_and_ends_it(stream: LiveStream, kicked: list[str]) -> None:
    session, _ = go_live(stream)
    with mock.patch("workers.live.record_session.apply_async"):
        services.stop_stream(stream)
    session.refresh_from_db()
    assert kicked == [stream.path]
    assert session.end_reason == "stopped"
    assert stream.status == LiveStatus.ENDED


def test_stats_hook_feeds_health(hook: Hook, stream: LiveStream) -> None:
    assert hook("stats", {"path": stream.path, "fps": 30}).status_code == 404  # not live
    session, _ = go_live(stream)
    assert hook("stats", {"path": stream.path, "fps": "29.97", "speed": "1.01"}).status_code == 200
    from django.core.cache import cache

    assert cache.get(f"live-stats:{session.pk}") == {"fps": 29.97, "speed": 1.01}


# ----------------------------------------------------------------------------- webhooks


def test_started_and_ended_webhooks(
    plan: Organization,
    stream: LiveStream,
    django_capture_on_commit_callbacks: Any,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    queued: list[int] = []
    monkeypatch.setattr("workers.webhooks.deliver.delay", lambda pk: queued.append(pk))
    monkeypatch.setattr("apps.developers.webhooks._resolve", lambda host, port: ["93.184.215.14"])
    webhooks.create_webhook(
        plan, url="https://hooks.example.com/live", events=["live:started", "live:ended"]
    )
    with django_capture_on_commit_callbacks(execute=True):
        session, _ = go_live(stream)
    with (
        mock.patch("workers.live.record_session.apply_async"),
        django_capture_on_commit_callbacks(execute=True),
    ):
        services.on_not_ready(stream.path, "conn-1")
    deliveries = list(WebhookDelivery.unscoped.order_by("pk"))
    assert [d.event for d in deliveries] == ["live:started", "live:ended"]
    started = deliveries[0].payload["payload"]
    assert started["id"] == stream.public_id
    assert started["sessionId"] == session.pk
    assert "streamKey" not in started
    assert started["ingest"]["rtmp"]["streamKey"].startswith(f"{stream.public_id}?key=lsk_****")
    assert len(queued) == 2
