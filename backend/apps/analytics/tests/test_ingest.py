"""Heartbeats, server-side playback events, the buffer and bandwidth."""

from __future__ import annotations

import base64
from datetime import date
from types import SimpleNamespace
from typing import Any

import pytest
from django.conf import settings
from django.core.management import call_command
from django.test import override_settings
from rest_framework.test import APIClient

from apps.accounts.models import Organization, User
from apps.analytics import buffer, ingest, piracy
from apps.analytics.models import BandwidthDaily, PlaybackEvent, SecurityEvent
from apps.analytics.store import get_store
from apps.playback import sessions

from .conftest import APP, Packaged, beat, mint, play, prow, srow, start, ts

pytestmark = pytest.mark.django_db


def events(token: str, **filters: Any) -> list[PlaybackEvent]:
    sid = ingest.session_id(token)
    return list(PlaybackEvent.objects.filter(session_id=sid, **filters).order_by("id"))


# ----------------------------------------------------------------------------- heartbeat


def test_heartbeat_records_playback_for_the_session(
    server: APIClient, player: APIClient, packaged: Packaged, plan: Organization
) -> None:
    token = play(server, player, packaged.video, userId="learner-1")
    first = beat(player, token, event="start")
    assert first.status_code == 200, first.content
    assert first.json() == {"interval": settings.ANALYTICS_HEARTBEAT_INTERVAL, "stop": None}
    assert first["Cache-Control"] == "no-store"
    body = {
        "position": 12.5,
        "watchedSeconds": 600,  # claimed; capped to the wall-clock time since the last one
        "rendition": {"height": 720, "bitrate": 2_800_000},
        "bufferSeconds": 1.5,
        "droppedFrames": 3,
        # The body cannot move the event to another organization or video:
        "org": "00000000-0000-0000-0000-000000000000",
        "videoId": "another",
    }
    assert beat(player, token, **body).status_code == 200

    rows = events(token)
    assert [r.event for r in rows] == ["session", "start", "heartbeat"]
    hb = rows[-1]
    assert str(hb.org_id) == str(plan.pk)
    assert hb.video_id == packaged.video.public_id
    assert hb.user_id == "learner-1"
    assert hb.viewer == "learner-1"
    assert hb.ip == "203.0.113.7"
    assert hb.position == 12.5
    assert hb.rendition_height == 720
    assert hb.buffer_ms == 1500
    assert hb.dropped_frames == 3
    assert 0 < hb.watched_ms <= 4000
    assert hb.bytes_estimate == 2_800_000 * hb.watched_ms // 8000
    assert ingest.bandwidth_bytes(plan, hb.ts.date()) == hb.bytes_estimate


def test_heartbeat_accepts_a_bearer_token_and_beacons(
    server: APIClient, player: APIClient, packaged: Packaged
) -> None:
    token = play(server, player, packaged.video)
    bearer = APIClient(HTTP_AUTHORIZATION=f"Bearer {token}")
    response = bearer.post(
        "/v1/playback/heartbeat", {"event": "pause", "position": 3}, format="json"
    )
    assert response.status_code == 200, response.content
    beacon = player.post(
        "/v1/playback/heartbeat",
        f'{{"sessionToken": "{token}", "event": "ended", "position": 20}}',
        content_type="text/plain",
    )
    assert beacon.status_code == 200, beacon.content
    assert [r.event for r in events(token)][-2:] == ["pause", "ended"]


def test_heartbeat_validates_its_body_and_token(
    server: APIClient, player: APIClient, packaged: Packaged
) -> None:
    token = play(server, player, packaged.video)
    url = "/v1/playback/heartbeat"
    assert player.post(url, {"event": "start", "position": 0}, format="json").status_code == 400
    bad: list[dict[str, Any]] = [
        {"event": "explode"},
        {"position": -1},
        {"watchedSeconds": 10_000},
        {"rendition": {"height": -5}},
        {"signals": {"visibility": "sideways"}},
    ]
    for body in bad:
        response = beat(player, token, **body)
        assert response.status_code == 400, body
    unknown = beat(player, "x" * 43)
    assert unknown.status_code == 401
    assert unknown.json()["code"] == "session_invalid"
    assert beat(player, "short").status_code == 401
    assert [r.event for r in events(token)] == ["session"]


def test_heartbeat_has_a_rate_limit_per_session(
    server: APIClient, player: APIClient, packaged: Packaged
) -> None:
    limits = {**settings.API_RATE_LIMITS, "heartbeat": {"rate": 1, "burst": 2}}
    first = play(server, player, packaged.video)
    second = play(server, player, packaged.video)
    with override_settings(API_RATE_LIMITS=limits):
        assert beat(player, first).status_code == 200
        assert beat(player, first).status_code == 200
        limited = beat(player, first)
        assert limited.status_code == 429
        assert limited.json()["code"] == "rate_limited"
        assert int(limited["Retry-After"]) >= 1
        assert beat(player, second).status_code == 200  # another session has its own bucket


def test_heartbeat_stops_a_session_once_the_viewer_is_blocked(
    server: APIClient, player: APIClient, packaged: Packaged, plan: Organization
) -> None:
    token = play(server, player, packaged.video, userId="learner-9")
    assert beat(player, token, event="start").json()["stop"] is None
    piracy.block(plan, "user_id", "learner-9", "Shared their login")
    response = beat(player, token)
    assert response.status_code == 200
    assert response.json()["stop"]["code"] == "blocked"
    assert sessions.lookup(token) is None  # revoked: manifests and keys stop too
    assert beat(player, token).status_code == 401


def test_watched_time_is_capped_by_the_clock(
    plan: Organization, monkeypatch: pytest.MonkeyPatch
) -> None:
    session = {"org": str(plan.pk), "sid": "abc", "vid": "v", "exp": 0}
    clock = SimpleNamespace(now=1000.0)
    monkeypatch.setattr(ingest, "time", SimpleNamespace(time=lambda: clock.now))

    def heartbeat(at: float, watched: float) -> int:
        clock.now = at
        row = ingest.heartbeat(session, {"event": "heartbeat", "watchedSeconds": watched})
        return row.watched_ms

    assert heartbeat(1000.0, 60) == 15_000  # first heartbeat: half the maximum
    assert heartbeat(1010.0, 60) == 12_000  # 10 s since the last one, plus 2 s slack
    assert heartbeat(1010.5, 1) == 1_000  # less than the ceiling is taken as it is
    assert heartbeat(2000.0, 60) == 30_000  # never more than 30 s per heartbeat


# ----------------------------------------------------------------------------- server events


def _b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def test_server_events_are_recorded_once_per_session(
    server: APIClient, player: APIClient, packaged: Packaged
) -> None:
    token = play(server, player, packaged.video)
    media = f"/v1/playback/media/{token}/hls/master.m3u8"
    assert player.get(media).status_code == 200
    assert player.get(media).status_code == 200
    key = f"/license/v1/keys/{packaged.hls_kid}?session={token}"
    assert player.get(key).status_code == 200
    assert player.get(key).status_code == 200
    assert [r.event for r in events(token)] == ["session", "manifest", "license"]

    client = APIClient(HTTP_AUTHORIZATION=f"Bearer {token}")
    foreign = _b64url(bytes(16))
    assert (
        client.post("/license/v1/clearkey", {"kids": [foreign]}, format="json").status_code == 403
    )
    refused = SecurityEvent.objects.get(reason="license_refused")
    assert refused.session_id == ingest.session_id(token)
    assert refused.detail == "key_not_allowed"


def test_refused_sessions_are_security_events(
    server: APIClient, player: APIClient, packaged: Packaged
) -> None:
    minted = mint(server, packaged.video, whitelisthref="example.com", userId="u-7")
    response = start(player, minted, ancestorOrigins=["https://evil.test"])
    assert response.json()["code"] == "domain_not_allowed"
    row = SecurityEvent.objects.get()
    assert (row.reason, row.blocked, row.user_id, row.ip) == (
        "domain_not_allowed", True, "u-7", "203.0.113.7",
    )  # fmt: skip
    assert row.video_id == packaged.video.public_id
    assert row.severity == piracy.RULES["bad_origin"].weight
    assert not PlaybackEvent.objects.exists()


# ----------------------------------------------------------------------------- buffer


@override_settings(ANALYTICS_BUFFER=True, ANALYTICS_FLUSH_SIZE=1000, ANALYTICS_FLUSH_BATCH=2)
def test_buffered_events_are_flushed_in_batches(plan: Organization) -> None:
    rows = [prow(plan.pk, watched_ms=1000, bytes_estimate=100, ts=ts(1, 10, n)) for n in range(5)]
    ingest.write(rows, [srow(plan.pk, "blocked")])
    assert not PlaybackEvent.objects.exists()
    assert buffer.size("playback") == 5
    assert ingest.flush() == 6
    assert PlaybackEvent.objects.count() == 5
    assert SecurityEvent.objects.count() == 1
    assert buffer.size("playback") == 0
    assert ingest.bandwidth_bytes(plan, date(2026, 11, 1)) == 500
    assert ingest.flush() == 0


@override_settings(ANALYTICS_BUFFER=True, ANALYTICS_FLUSH_SIZE=3)
def test_a_full_buffer_queues_a_flush(plan: Organization) -> None:
    ingest.write([prow(plan.pk), prow(plan.pk)])
    assert PlaybackEvent.objects.count() == 0
    ingest.write([prow(plan.pk)])  # three waiting: the flush task runs (eagerly in tests)
    assert PlaybackEvent.objects.count() == 3


@override_settings(ANALYTICS_BUFFER=True)
def test_a_failed_flush_keeps_the_rows(plan: Organization, monkeypatch: pytest.MonkeyPatch) -> None:
    ingest.write([prow(plan.pk), prow(plan.pk)])

    def broken(*args: Any) -> None:
        raise ConnectionError("store down")

    monkeypatch.setattr(ingest, "persist", broken)
    with pytest.raises(ConnectionError):
        ingest.flush()
    assert buffer.size("playback") == 2
    monkeypatch.undo()
    assert ingest.flush() == 2


def test_bandwidth_adds_up_per_day_and_org(plan: Organization, other_org: Organization) -> None:
    ingest.persist(
        [
            prow(plan.pk, bytes_estimate=1000, ts=ts(1, 1)),
            prow(plan.pk, bytes_estimate=500, ts=ts(1, 23)),
            prow(plan.pk, bytes_estimate=7, ts=ts(2, 1)),
            prow(other_org.pk, bytes_estimate=99, ts=ts(1, 1)),
        ],
        [],
    )
    ingest.persist([prow(plan.pk, bytes_estimate=1, ts=ts(1, 2))], [])
    assert ingest.bandwidth_bytes(plan, date(2026, 11, 1)) == 1501
    assert ingest.bandwidth_bytes(str(plan.pk), date(2026, 11, 2)) == 7
    assert ingest.bandwidth_bytes(other_org, date(2026, 11, 1)) == 99
    assert ingest.bandwidth_bytes(plan, date(2026, 11, 3)) == 0
    assert BandwidthDaily.unscoped.filter(organization=plan).count() == 2


def test_analytics_migrate_is_a_no_op_with_the_sql_store(
    capsys: pytest.CaptureFixture[str],
) -> None:
    assert get_store().name == "sql"
    call_command("analytics_migrate")
    assert "Nothing to do" in capsys.readouterr().out


def test_tasks_route_to_the_default_queue() -> None:
    from config.celery import app

    for name in (
        "workers.analytics.flush_events",
        "workers.analytics.run_piracy_rules",
        "workers.analytics.expire_original_downloads",
    ):
        route = app.amqp.router.route({}, name)
        assert route["queue"].name == "default", name
    schedule = {entry["task"] for entry in app.conf.beat_schedule.values()}
    assert {
        "workers.analytics.flush_events",
        "workers.analytics.run_piracy_rules",
        "workers.analytics.expire_original_downloads",
    } <= schedule


def test_heartbeat_tenancy_other_orgs_see_nothing(
    server: APIClient, player: APIClient, packaged: Packaged, api_client: APIClient,
    other_org: Organization, make_member: Any,
) -> None:  # fmt: skip
    token = play(server, player, packaged.video, userId="learner-1")
    assert beat(player, token, event="start").status_code == 200
    from apps.billing.services import start_trial

    start_trial(other_org)
    outsider: User = make_member(other_org, "owner")
    api_client.force_login(outsider)
    overview = api_client.get(f"{APP}analytics/overview/").json()
    assert overview["data"]["totals"]["views"] == 0
    assert api_client.get(f"{APP}analytics/watch-time/").json()["data"]["rows"] == []
