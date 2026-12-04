"""Event rows, query filters and the interface every event store implements.

Both stores (``SqlStore`` and ``ClickHouseStore``) answer the same questions with the same shapes;
``apps/analytics/tests/test_store_contract.py`` runs one suite against each.

Conventions:
  * days are UTC dates; ``Filters.end`` is inclusive;
  * a **view** is a player ``start`` event; **watch time** is the sum of ``watched_ms``;
  * a **viewer** is the OTP's ``userId``, or ``ip:<address>`` when the OTP has none;
  * ``video_ids=None`` means every video, an empty tuple means none.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from datetime import UTC, date, datetime, time, timedelta
from typing import Any, Protocol

PLAYER_EVENTS = ("start", "heartbeat", "pause", "seek", "ended", "error")
SERVER_EVENTS = ("session", "license", "manifest")
EVENTS = PLAYER_EVENTS + SERVER_EVENTS
DIMENSIONS = ("device", "browser", "os", "country", "referrer_domain")
HEATMAP_BUCKET = 5  # seconds


def viewer_key(user_id: str, ip: str | None) -> str:
    return user_id if user_id else f"ip:{ip or 'unknown'}"


def _ts(value: Any) -> datetime:
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=UTC)
    return datetime.fromtimestamp(float(value), tz=UTC)


@dataclass
class PlaybackRow:
    org_id: str
    video_id: str
    session_id: str
    event: str
    ts: datetime
    user_id: str = ""
    ip: str = ""
    country: str = ""
    device: str = ""
    browser: str = ""
    os: str = ""
    device_fingerprint: str = ""
    referrer_domain: str = ""
    position: float = 0.0
    watched_ms: int = 0
    rendition_height: int = 0
    bitrate: int = 0
    buffer_ms: int = 0
    dropped_frames: int = 0
    error_code: str = ""
    bytes_estimate: int = 0
    viewer: str = field(default="")

    def __post_init__(self) -> None:
        self.ts = _ts(self.ts)
        self.org_id = str(self.org_id)
        if not self.viewer:
            self.viewer = viewer_key(self.user_id, self.ip)

    def to_json(self) -> dict[str, Any]:
        data = asdict(self)
        data["ts"] = self.ts.timestamp()
        return data

    @classmethod
    def from_json(cls, data: dict[str, Any]) -> PlaybackRow:
        return cls(**data)


@dataclass
class SecurityRow:
    org_id: str
    reason: str
    ts: datetime
    user_id: str = ""
    session_id: str = ""
    video_id: str = ""
    ip: str = ""
    country: str = ""
    device_fingerprint: str = ""
    user_agent: str = ""
    detail: str = ""
    blocked: bool = False
    severity: int = 0
    viewer: str = field(default="")

    def __post_init__(self) -> None:
        self.ts = _ts(self.ts)
        self.org_id = str(self.org_id)
        if not self.viewer:
            self.viewer = viewer_key(self.user_id, self.ip)

    def to_json(self) -> dict[str, Any]:
        data = asdict(self)
        data["ts"] = self.ts.timestamp()
        return data

    @classmethod
    def from_json(cls, data: dict[str, Any]) -> SecurityRow:
        return cls(**data)


@dataclass(frozen=True)
class Filters:
    org_id: str
    start: date
    end: date
    video_ids: tuple[str, ...] | None = None
    user_id: str | None = None

    @property
    def since(self) -> datetime:
        return datetime.combine(self.start, time.min, tzinfo=UTC)

    @property
    def until(self) -> datetime:
        """Exclusive upper bound: midnight after ``end``."""
        return datetime.combine(self.end + timedelta(days=1), time.min, tzinfo=UTC)

    @property
    def matches_nothing(self) -> bool:
        return self.video_ids is not None and len(self.video_ids) == 0


Row = dict[str, Any]


class EventStore(Protocol):
    """What the analytics endpoints and piracy rules need from an event store."""

    name: str

    # ------------------------------------------------------------------ writing
    def insert_playback(self, rows: list[PlaybackRow]) -> None: ...
    def insert_security(self, rows: list[SecurityRow]) -> None: ...
    def delete_org(self, org_id: str) -> None: ...
    def has_events(self, org_id: str) -> bool: ...

    # ------------------------------------------------------------------ dashboards
    def totals(self, f: Filters) -> Row:
        """``{views, viewers, watch_ms, completions, bytes}``."""
        ...

    def daily(self, f: Filters) -> list[Row]:
        """Days with activity: ``{day, views, viewers, watch_ms, completions, bytes}``."""
        ...

    def videos(self, f: Filters, limit: int = 500) -> list[Row]:
        """Per video, most viewed first: ``{video_id, views, viewers, watch_ms, completions,
        bytes}``."""
        ...

    def heatmap(self, f: Filters, video_id: str) -> list[Row]:
        """``{bucket, views}`` per 5-second bucket of the video's timeline (``bucket`` is the
        bucket's first second); ``views`` counts heartbeats played in that bucket."""
        ...

    def users(self, f: Filters, limit: int = 500) -> list[Row]:
        """Per ``userId`` (anonymous viewers left out), most watched first: ``{user_id, views,
        videos, watch_ms, last_seen}``."""
        ...

    def user_videos(self, f: Filters, user_id: str) -> list[Row]:
        """One userId's videos: ``{video_id, views, watch_ms, last_seen}``."""
        ...

    def breakdown(self, f: Filters, dimension: str) -> list[Row]:
        """Views and watch time by device, browser, os, country or referrer_domain:
        ``{key, views, watch_ms}``."""
        ...

    def security_reasons(self, f: Filters) -> list[Row]:
        """Blocked events by reason: ``{reason, count}``."""
        ...

    def security_daily(self, f: Filters) -> list[Row]:
        """Blocked events per day: ``{day, count}``."""
        ...

    def blocked_by_viewer(self, f: Filters) -> dict[str, int]:
        """Blocked events per viewer."""
        ...

    # ------------------------------------------------------------------ piracy rules
    def active_orgs(self, since: datetime) -> list[str]: ...

    def user_spread(
        self, org_id: str, since: datetime, max_ips: int, max_countries: int
    ) -> list[Row]:
        """UserIds whose sessions since ``since`` came from more than ``max_ips`` addresses or
        ``max_countries`` countries: ``{user_id, ips, countries, ip_list, country_list}``."""
        ...

    def license_failures(self, org_id: str, since: datetime, min_count: int) -> list[Row]:
        """Sessions with at least ``min_count`` refused license requests:
        ``{session_id, user_id, ip, video_id, count}``."""
        ...

    def sessions_without_license(self, org_id: str, since: datetime, until: datetime) -> list[Row]:
        """Sessions that fetched a manifest in the period but never a key:
        ``{session_id, user_id, ip, country, video_id, device_fingerprint, ts}``."""
        ...

    def watch_ms_by_user(
        self, org_id: str, video_ids: tuple[str, ...], since: datetime
    ) -> dict[str, int]: ...

    def viewer_sessions(
        self, org_id: str, viewer: str, since: datetime, limit: int = 200
    ) -> list[Row]:
        """Sessions a viewer started: ``{session_id, video_id, ip, country, device, browser, os,
        device_fingerprint, ts}``, newest first."""
        ...
