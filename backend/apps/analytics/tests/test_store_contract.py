"""One suite, both event stores: ``SqlStore`` always, ``ClickHouseStore`` when a server answers.

The ClickHouse half is marked ``clickhouse`` and skips when ``CLICKHOUSE_HOST`` (default
localhost:8123) is unreachable. It uses its own database (``CLICKHOUSE_TEST_DATABASE``, default
``vaultstream_test``), applies the migrations there and empties every table between tests.
CI runs it against a ClickHouse service container with ``CLICKHOUSE_REQUIRED=1``, which turns the
skip into a failure.
"""

from __future__ import annotations

import os
import uuid
from collections.abc import Iterator
from datetime import date, timedelta
from typing import Any

import pytest
from django.conf import settings

from apps.analytics.store import EventStore, Filters
from apps.analytics.store.sql import SqlStore

from .conftest import prow, srow, ts

pytestmark = pytest.mark.django_db

ORG = str(uuid.uuid4())
OTHER = str(uuid.uuid4())
DAY1, DAY2 = date(2026, 11, 1), date(2026, 11, 2)
_state: dict[str, bool] = {}


def _clickhouse() -> Iterator[EventStore]:
    from apps.analytics.management.commands.analytics_migrate import migrate
    from apps.analytics.store.clickhouse import ClickHouseStore, connect

    config = {
        **settings.CLICKHOUSE,
        "database": os.environ.get("CLICKHOUSE_TEST_DATABASE", "vaultstream_test"),
    }
    if "reachable" not in _state:  # asked once per run: an absent server costs a timeout
        try:
            _state["reachable"] = bool(connect(config, connect_timeout=1).ping())
        except Exception:  # any connection failure means "no server here"
            _state["reachable"] = False
    if not _state["reachable"]:
        if os.environ.get("CLICKHOUSE_REQUIRED"):
            pytest.fail("CLICKHOUSE_REQUIRED is set but ClickHouse is not reachable")
        pytest.skip("ClickHouse is not reachable")
    if not _state.get("migrated"):
        migrate(config)
        assert migrate(config) == []  # idempotent: a second run applies nothing
        _state["migrated"] = True
    store = ClickHouseStore(config)
    store.truncate()
    yield store
    store.truncate()


@pytest.fixture(params=["sql", pytest.param("clickhouse", marks=pytest.mark.clickhouse)])
def store(request: pytest.FixtureRequest) -> Iterator[EventStore]:
    if request.param == "sql":
        yield SqlStore()
    else:
        yield from _clickhouse()


def _session(org: str, sid: str, user: str, ip: str, country: str, video: str, day: int,
             hour: int, **client: Any) -> dict[str, Any]:  # fmt: skip
    return {
        "org_id": org,
        "session_id": sid,
        "user_id": user,
        "ip": ip,
        "country": country,
        "video_id": video,
        **client,
        "_day": day,
        "_hour": hour,
    }


def _rows(base: dict[str, Any], events: list[tuple[str, int, dict[str, Any]]]) -> list[Any]:
    """``(event, minute, values)`` rows for one session."""
    fixed = {k: v for k, v in base.items() if not k.startswith("_")}
    org = fixed.pop("org_id")
    return [
        prow(org, event=event, ts=ts(base["_day"], base["_hour"], minute), **fixed, **values)
        for event, minute, values in events
    ]


REFUSED = {"user_id": "u1", "session_id": "s2", "ip": "198.51.100.2", "video_id": "v2"}
DESKTOP = {"device": "desktop", "browser": "Chrome", "os": "Windows"}
PHONE = {"device": "mobile", "browser": "Safari", "os": "iOS"}


@pytest.fixture
def data(store: EventStore) -> EventStore:
    s1 = _session(ORG, "s1", "u1", "192.0.2.1", "IN", "v1", 1, 10, **DESKTOP)
    s2 = _session(ORG, "s2", "u1", "198.51.100.2", "US", "v2", 2, 9, **DESKTOP)
    s3 = _session(ORG, "s3", "", "203.0.113.9", "", "v1", 2, 11, **PHONE)
    other = _session(OTHER, "o1", "u1", "192.0.2.50", "IN", "v1", 1, 10, **DESKTOP)
    playback = [
        *_rows(s1, [
            ("session", 0, {}), ("manifest", 0, {}), ("license", 0, {}),
            ("start", 0, {"position": 0}),
            ("heartbeat", 1, {"position": 2, "watched_ms": 10_000, "bytes_estimate": 1000}),
            ("heartbeat", 2, {"position": 7, "watched_ms": 5_000, "bytes_estimate": 500}),
            ("ended", 3, {"position": 12}),
        ]),
        *_rows(s2, [
            ("session", 0, {}), ("manifest", 0, {}), ("start", 0, {}),
            ("heartbeat", 1, {"position": 3, "watched_ms": 4_000, "bytes_estimate": 200}),
        ]),
        *_rows(s3, [
            ("session", 0, {}), ("start", 0, {}),
            ("heartbeat", 1, {"position": 1, "watched_ms": 2_000}),
        ]),
        *_rows(other, [
            ("session", 0, {}), ("start", 0, {}),
            ("heartbeat", 1, {"position": 1, "watched_ms": 99_000, "bytes_estimate": 9000}),
        ]),
    ]  # fmt: skip
    security = [
        srow(ORG, "domain_not_allowed", user_id="u1", ip="192.0.2.1", ts=ts(1, 8)),
        srow(ORG, "blocked", ip="203.0.113.9", ts=ts(2, 8)),
        srow(ORG, "devtools", user_id="u1", session_id="s1", blocked=False, ts=ts(1, 10, 2)),
        *[srow(ORG, "license_refused", ts=ts(2, 9, n), **REFUSED) for n in range(3)],
        srow(OTHER, "blocked", user_id="u1", ts=ts(1, 9)),
    ]
    store.insert_playback(playback)
    store.insert_security(security)
    return store


def f(**extra: Any) -> Filters:
    return Filters(org_id=ORG, start=DAY1, end=DAY2, **extra)


def test_totals_and_filters(data: EventStore) -> None:
    assert data.totals(f()) == {
        "views": 3, "viewers": 2, "watch_ms": 21_000, "completions": 1, "bytes": 1700,
    }  # fmt: skip
    assert data.totals(f(user_id="u1"))["watch_ms"] == 19_000
    assert data.totals(f(video_ids=("v2",)))["views"] == 1
    empty = {"views": 0, "viewers": 0, "watch_ms": 0, "completions": 0, "bytes": 0}
    assert data.totals(f(video_ids=())) == empty
    outside = Filters(org_id=ORG, start=DAY2 + timedelta(days=1), end=DAY2 + timedelta(days=3))
    assert data.totals(outside) == empty
    assert data.totals(Filters(org_id=OTHER, start=DAY1, end=DAY2))["watch_ms"] == 99_000


def test_daily_and_videos(data: EventStore) -> None:
    assert data.daily(f()) == [
        {"day": DAY1, "views": 1, "viewers": 1, "watch_ms": 15_000, "completions": 1,
         "bytes": 1500},
        {"day": DAY2, "views": 2, "viewers": 2, "watch_ms": 6_000, "completions": 0,
         "bytes": 200},
    ]  # fmt: skip
    assert data.daily(f(video_ids=())) == []
    assert data.videos(f()) == [
        {"video_id": "v1", "views": 2, "viewers": 2, "watch_ms": 17_000, "completions": 1,
         "bytes": 1500},
        {"video_id": "v2", "views": 1, "viewers": 1, "watch_ms": 4_000, "completions": 0,
         "bytes": 200},
    ]  # fmt: skip
    assert [r["video_id"] for r in data.videos(f(user_id="u1"))] == ["v1", "v2"]
    assert len(data.videos(f(), limit=1)) == 1


def test_heatmap(data: EventStore) -> None:
    assert data.heatmap(f(), "v1") == [{"bucket": 0, "views": 2}, {"bucket": 5, "views": 1}]
    assert data.heatmap(f(user_id="u1"), "v1") == [
        {"bucket": 0, "views": 1},
        {"bucket": 5, "views": 1},
    ]
    assert data.heatmap(f(), "nope") == []


def test_users(data: EventStore) -> None:
    rows = data.users(f())
    assert [(r["user_id"], r["views"], r["videos"], r["watch_ms"]) for r in rows] == [
        ("u1", 2, 2, 19_000)
    ]  # the anonymous viewer is left out
    assert rows[0]["last_seen"] == ts(2, 9, 1)
    videos = data.user_videos(f(), "u1")
    assert [(r["video_id"], r["views"], r["watch_ms"]) for r in videos] == [
        ("v1", 1, 15_000),
        ("v2", 1, 4_000),
    ]
    assert videos[0]["last_seen"] == ts(1, 10, 3)
    assert data.user_videos(f(), "nobody") == []


def test_breakdown(data: EventStore) -> None:
    by_country = {r["key"]: (r["views"], r["watch_ms"]) for r in data.breakdown(f(), "country")}
    assert by_country == {"IN": (1, 15_000), "US": (1, 4_000), "": (1, 2_000)}
    devices = data.breakdown(f(), "device")
    assert devices[0] == {"key": "desktop", "views": 2, "watch_ms": 19_000}
    assert devices[1] == {"key": "mobile", "views": 1, "watch_ms": 2_000}
    with pytest.raises(ValueError, match="dimension"):
        data.breakdown(f(), "ip")


def test_security_queries(data: EventStore) -> None:
    assert data.security_reasons(f()) == [
        {"reason": "license_refused", "count": 3},
        {"reason": "blocked", "count": 1},
        {"reason": "domain_not_allowed", "count": 1},
    ]  # not the devtools signal, which did not block anything
    assert data.security_daily(f()) == [{"day": DAY1, "count": 1}, {"day": DAY2, "count": 4}]
    assert data.blocked_by_viewer(f()) == {"u1": 4, "ip:203.0.113.9": 1}
    assert data.security_reasons(f(user_id="u1"))[0] == {"reason": "license_refused", "count": 3}
    assert data.security_reasons(f(video_ids=())) == []


def test_piracy_rule_queries(data: EventStore) -> None:
    since = ts(1, 0)
    assert set(data.active_orgs(since)) == {ORG, OTHER}
    assert data.active_orgs(ts(3, 0)) == []

    assert data.user_spread(ORG, since, 1, 1) == [
        {"user_id": "u1", "ips": 2, "countries": 2,
         "ip_list": ["192.0.2.1", "198.51.100.2"], "country_list": ["IN", "US"]},
    ]  # fmt: skip
    assert data.user_spread(ORG, since, 5, 5) == []
    assert data.user_spread(ORG, ts(2, 0), 1, 1) == []

    failures = data.license_failures(ORG, since, 3)
    assert [(r["session_id"], r["count"], r["user_id"], r["video_id"]) for r in failures] == [
        ("s2", 3, "u1", "v2")
    ]
    assert data.license_failures(ORG, since, 4) == []

    orphans = data.sessions_without_license(ORG, since, ts(3, 0))
    assert [(r["session_id"], r["user_id"], r["ip"], r["video_id"]) for r in orphans] == [
        ("s2", "u1", "198.51.100.2", "v2")
    ]  # s1 asked for a key; s3 never fetched a manifest
    assert orphans[0]["ts"] == ts(2, 9)
    assert data.sessions_without_license(ORG, since, ts(2, 9)) == []  # too recent

    assert data.watch_ms_by_user(ORG, ("v1",), since) == {"u1": 15_000}
    assert data.watch_ms_by_user(ORG, ("v1", "v2"), since) == {"u1": 19_000}
    assert data.watch_ms_by_user(ORG, (), since) == {}

    sessions = data.viewer_sessions(ORG, "u1", since)
    assert [(r["session_id"], r["video_id"], r["country"]) for r in sessions] == [
        ("s2", "v2", "US"),
        ("s1", "v1", "IN"),
    ]
    assert sessions[0]["ts"] == ts(2, 9)
    assert data.viewer_sessions(ORG, "ip:203.0.113.9", since)[0]["device"] == "mobile"


def test_delete_org(data: EventStore) -> None:
    assert data.has_events(ORG)
    data.delete_org(ORG)
    assert not data.has_events(ORG)
    assert data.totals(f())["views"] == 0
    assert data.security_reasons(f()) == []
    assert data.has_events(OTHER)
