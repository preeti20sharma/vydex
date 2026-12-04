"""Ingest health from MediaMTX (mocked HTTP), pushed to dashboards; lost broadcasts; gating."""

from __future__ import annotations

from datetime import timedelta
from typing import Any
from unittest import mock

import pytest
import requests
from django.core.cache import cache
from django.utils import timezone

from apps.accounts.models import Organization
from apps.billing.models import Subscription
from apps.live import gating, mediamtx, services
from apps.live.mediamtx import kick_path as real_kick_path
from apps.live.models import LiveSession, LiveStatus, LiveStream

from .conftest import SOURCE, go_live

pytestmark = pytest.mark.django_db


def path_item(stream: LiveStream, received: int, ready: bool = True) -> dict[str, Any]:
    return {
        "name": stream.path,
        "ready": ready,
        "bytesReceived": received,
        "readers": [{"type": "rtspSession", "id": "r1"}],
        "source": {"type": "rtmpConn", "id": "conn-1"},
    }


def test_health_samples_bitrate_and_pushes_to_the_org(stream: LiveStream) -> None:
    session, _ = go_live(stream)
    now = timezone.now()
    with (
        mock.patch.object(mediamtx, "list_paths", return_value=[path_item(stream, 1_000_000)]),
        mock.patch("apps.live.services.notify_org") as notify,
    ):
        assert services.poll_health(now) == 1
    with (
        mock.patch.object(mediamtx, "list_paths", return_value=[path_item(stream, 6_625_000)]),
        mock.patch("apps.live.services.notify_org") as notify,
    ):
        services.transcoder_stats(stream.path, {"fps": 30, "speed": 1.0})
        assert services.poll_health(now + timedelta(seconds=10)) == 1
    session.refresh_from_db()
    first, second = session.health
    assert first["issues"] == []
    assert first["bitrate_kbps"] == 0
    assert second["bitrate_kbps"] == 4500
    assert second["status"] == "good"
    assert second["fps"] == 30
    assert second["readers"] == 1
    assert second["keyframe_interval"] == 2.0
    org_id, payload = notify.call_args.args
    assert str(org_id) == str(stream.organization_id)
    assert payload["type"] == "live.health"
    assert payload["streamId"] == stream.public_id
    assert payload["sample"] == second
    assert payload["sessionId"] == session.pk


def test_health_flags_problems(stream: LiveStream) -> None:
    session, _ = go_live(stream, source={**SOURCE, "keyframeInterval": 8.0})
    now = timezone.now()
    with mock.patch("apps.live.services.notify_org"):
        with mock.patch.object(mediamtx, "list_paths", return_value=[path_item(stream, 500)]):
            services.poll_health(now)
        services.transcoder_stats(stream.path, {"fps": 12, "speed": 0.5})
        with mock.patch.object(mediamtx, "list_paths", return_value=[path_item(stream, 500)]):
            services.poll_health(now + timedelta(seconds=10))
    session.refresh_from_db()
    sample = session.health[-1]
    assert set(sample["issues"]) == {"no_data", "keyframe_interval", "low_fps", "transcoder_slow"}
    assert sample["status"] == "bad"


def test_a_path_that_disappears_ends_the_broadcast(stream: LiveStream) -> None:
    session, _ = go_live(stream)
    LiveSession.unscoped.filter(pk=session.pk).update(
        started_at=timezone.now() - timedelta(minutes=5)
    )
    with (
        mock.patch.object(mediamtx, "list_paths", return_value=[]),
        mock.patch("workers.live.record_session.apply_async"),
    ):
        for _ in range(services.LOST_AFTER_MISSES):
            services.poll_health()
    session.refresh_from_db()
    stream.refresh_from_db()
    assert session.status == LiveSession.Status.ENDED
    assert session.end_reason == "lost"
    assert stream.status == LiveStatus.ENDED


def test_health_survives_mediamtx_being_down(stream: LiveStream) -> None:
    go_live(stream)
    with mock.patch.object(mediamtx, "list_paths", side_effect=mediamtx.MediaMtxError("down")):
        assert services.poll_health() == 0


def test_health_beat_task(stream: LiveStream) -> None:
    from workers.live import poll_health

    go_live(stream)
    with (
        mock.patch.object(mediamtx, "list_paths", return_value=[path_item(stream, 10)]),
        mock.patch("apps.live.services.notify_org"),
    ):
        assert poll_health() == 1


# ----------------------------------------------------------------------------- MediaMTX client


def response(status: int, body: Any = None) -> mock.Mock:
    return mock.Mock(status_code=status, json=lambda: body)


def test_list_paths_pages_through_results(settings: Any) -> None:
    settings.MEDIAMTX_API_URL = "http://mediamtx:9997/"
    pages = [
        response(200, {"pageCount": 2, "items": [{"name": "live/a"}]}),
        response(200, {"pageCount": 2, "items": [{"name": "live/b"}]}),
    ]
    with mock.patch("requests.get", side_effect=pages) as get:
        assert [p["name"] for p in mediamtx.list_paths()] == ["live/a", "live/b"]
    assert (
        get.call_args_list[0].args[0]
        == "http://mediamtx:9997/v3/paths/list?itemsPerPage=200&page=0"
    )


def test_kick_path_finds_and_kicks_the_publisher(settings: Any) -> None:
    settings.MEDIAMTX_API_URL = "http://mediamtx:9997"
    found = response(200, {"name": "live/a", "source": {"type": "srtConn", "id": "abc-1"}})
    with (
        mock.patch("requests.get", return_value=found),
        mock.patch("requests.post", return_value=response(200)) as post,
    ):
        assert real_kick_path("live/a") is True
    assert post.call_args.args[0] == "http://mediamtx:9997/v3/srtconns/kick/abc-1"
    with mock.patch("requests.get", return_value=response(404)):
        assert real_kick_path("live/a") is False
    with (
        mock.patch("requests.get", side_effect=requests.ConnectionError("refused")),
        pytest.raises(mediamtx.MediaMtxError),
    ):
        real_kick_path("live/a")
    assert mediamtx.kick("webrtcSession", "x") is False


# ----------------------------------------------------------------------------- gating


def test_trial_includes_every_live_feature(plan: Organization) -> None:
    access = gating.access(plan)
    assert access.allowed
    assert access.trial
    assert access.plan_id == "trial"
    assert all(access.has(f) for f in gating.GATED)


def test_expired_plans_have_no_live(org: Organization) -> None:
    from .conftest import subscribe_live

    subscribe_live(org, "live-scale")
    assert gating.access(org).concurrent_viewers == 5000
    Subscription.unscoped.filter(organization=org).update(
        expires_at=timezone.now() - timedelta(days=1)
    )
    cache.clear()
    assert gating.access(org).allowed is False
    assert gating.allowed(org.pk) is False


def test_excluded_features_are_removed(org: Organization) -> None:
    from .conftest import subscribe_live

    sub = subscribe_live(org, "live-growth")
    sub.excluded_features = ["polls"]
    sub.save()
    access = gating.access(org)
    assert access.has(gating.CHAT)
    assert not access.has(gating.POLLS)


def test_deploy_check_for_the_hook_secret(settings: Any) -> None:
    from apps.live.checks import live_hook_secret_configured

    settings.LIVE_HOOK_SECRET = ""
    assert [m.id for m in live_hook_secret_configured(None)] == ["live.I001"]
    settings.LIVE_HOOK_SECRET = "dev-only-live-hook-secret"
    assert [m.id for m in live_hook_secret_configured(None)] == ["live.W001"]
    settings.LIVE_HOOK_SECRET = "x" * 43
    assert live_hook_secret_configured(None) == []
