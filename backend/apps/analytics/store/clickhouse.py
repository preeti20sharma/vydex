"""The ClickHouse event store, for Docker and production (``ANALYTICS_STORE=clickhouse``).

Writes are batched by the flush task (``apps.analytics.ingest.flush``). Dashboards read the
materialized rollups (``video_daily``, ``user_watch_daily``, ``video_heatmap``) unless a userId
filter is set, which only the raw ``playback_events`` table can answer. The schema is in
``clickhouse_schema.py`` and is applied by ``manage.py analytics_migrate``.

Queries use server-side parameters (``{name:Type}``); only table and column names chosen from
fixed lists are put into the SQL text.
"""

from __future__ import annotations

import re
import threading
import uuid
from datetime import UTC, date, datetime
from typing import Any

from django.conf import settings

from .base import DIMENSIONS, Filters, PlaybackRow, Row, SecurityRow
from .clickhouse_schema import TABLES

_DB_NAME = re.compile(r"^[A-Za-z_][A-Za-z0-9_]{0,62}$")

PLAYBACK_COLUMNS = (
    "org_id",
    "video_id",
    "session_id",
    "user_id",
    "viewer",
    "ip",
    "country",
    "device",
    "browser",
    "os",
    "device_fingerprint",
    "referrer_domain",
    "event",
    "position",
    "watched_ms",
    "rendition_height",
    "bitrate",
    "buffer_ms",
    "dropped_frames",
    "error_code",
    "bytes_estimate",
    "ts",
)
SECURITY_COLUMNS = (
    "org_id",
    "user_id",
    "viewer",
    "session_id",
    "video_id",
    "ip",
    "country",
    "device_fingerprint",
    "user_agent",
    "reason",
    "detail",
    "blocked",
    "severity",
    "ts",
)


def database_name(config: dict[str, Any] | None = None) -> str:
    name = str((config or settings.CLICKHOUSE).get("database") or "vaultstream")
    if not _DB_NAME.match(name):
        raise ValueError(f"Invalid ClickHouse database name {name!r}")
    return name


def connect(config: dict[str, Any] | None = None, **extra: Any) -> Any:
    """A clickhouse-connect client for the configured server (no default database: every
    statement names its database)."""
    import clickhouse_connect

    config = config or settings.CLICKHOUSE
    return clickhouse_connect.get_client(
        host=config.get("host", "localhost"),
        port=int(config.get("port", 8123)),
        username=config.get("username", "default"),
        password=config.get("password", ""),
        secure=bool(config.get("secure", False)),
        **extra,
    )


def _ms(moment: datetime) -> int:
    return int(moment.timestamp() * 1000)


def _aware(value: Any) -> Any:
    if isinstance(value, datetime) and value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value


def _int(value: Any) -> int:
    return int(value or 0)


class ClickHouseStore:
    name = "clickhouse"

    def __init__(self, config: dict[str, Any] | None = None) -> None:
        self.config = dict(config or settings.CLICKHOUSE)
        self.db = database_name(self.config)
        self._local = threading.local()

    # ------------------------------------------------------------------ plumbing

    @property
    def client(self) -> Any:
        # clickhouse-connect clients are not safe to share between threads.
        client = getattr(self._local, "client", None)
        if client is None:
            client = connect(self.config)
            self._local.client = client
        return client

    def _sql(self, text: str) -> str:
        return text.replace("{db}", self.db)

    def query(self, text: str, **params: Any) -> list[Row]:
        result = self.client.query(self._sql(text), parameters=params)
        return [{k: _aware(v) for k, v in row.items()} for row in result.named_results()]

    def command(self, text: str, **params: Any) -> Any:
        return self.client.command(self._sql(text), parameters=params or None)

    @staticmethod
    def _where(f: Filters, *, day_column: str | None = None) -> tuple[str, dict[str, Any]]:
        """WHERE clause and parameters for a filter. Rollups filter on ``day``; raw tables on
        ``ts``."""
        params: dict[str, Any] = {"org": f.org_id}
        parts = ["org_id = {org:UUID}"]
        if day_column:
            parts.append(f"{day_column} >= {{start:Date}} AND {day_column} <= {{end:Date}}")
            params.update(start=f.start, end=f.end)
        else:
            parts.append(
                "ts >= fromUnixTimestamp64Milli({since:Int64}) "
                "AND ts < fromUnixTimestamp64Milli({until:Int64})"
            )
            params.update(since=_ms(f.since), until=_ms(f.until))
        if f.video_ids is not None:
            parts.append("video_id IN {videos:Array(String)}")
            params["videos"] = list(f.video_ids)
        if f.user_id:
            parts.append("user_id = {user:String}")
            params["user"] = f.user_id
        return " AND ".join(parts), params

    # ------------------------------------------------------------------ writing

    def insert_playback(self, rows: list[PlaybackRow]) -> None:
        if not rows:
            return
        data = [
            [uuid.UUID(r.org_id) if c == "org_id" else getattr(r, c) for c in PLAYBACK_COLUMNS]
            for r in rows
        ]
        self.client.insert(
            "playback_events", data, column_names=list(PLAYBACK_COLUMNS), database=self.db
        )

    def insert_security(self, rows: list[SecurityRow]) -> None:
        if not rows:
            return
        data = []
        for r in rows:
            values = []
            for c in SECURITY_COLUMNS:
                value = getattr(r, c)
                if c == "org_id":
                    value = uuid.UUID(r.org_id)
                elif c == "blocked":
                    value = 1 if value else 0
                values.append(value)
            data.append(values)
        self.client.insert(
            "security_events", data, column_names=list(SECURITY_COLUMNS), database=self.db
        )

    def delete_org(self, org_id: str) -> None:
        for table in TABLES:
            self.command(f"DELETE FROM {{db}}.{table} WHERE org_id = {{org:UUID}}", org=org_id)

    def has_events(self, org_id: str) -> bool:
        rows = self.query(
            "SELECT 1 AS found FROM {db}.playback_events WHERE org_id = {org:UUID} LIMIT 1",
            org=org_id,
        )
        return bool(rows)

    def truncate(self) -> None:
        """Empty every table (tests only)."""
        for table in TABLES:
            self.command(f"TRUNCATE TABLE IF EXISTS {{db}}.{table}")

    # ------------------------------------------------------------------ dashboards

    _RAW_METRICS = (
        "countIf(event = 'start') AS views, uniqExact(viewer) AS viewers, "
        "sum(watched_ms) AS watch_ms, countIf(event = 'ended') AS completions, "
        "sum(bytes_estimate) AS bytes"
    )
    _ROLLUP_METRICS = (
        "sum(views) AS views, uniqMerge(viewers) AS viewers, sum(watch_ms) AS watch_ms, "
        "sum(completions) AS completions, sum(bytes) AS bytes"
    )

    def _metrics_source(self, f: Filters) -> tuple[str, str, dict[str, Any]]:
        if f.user_id:
            where, params = self._where(f)
            return self._RAW_METRICS, f"{{db}}.playback_events WHERE {where}", params
        where, params = self._where(f, day_column="day")
        return self._ROLLUP_METRICS, f"{{db}}.video_daily WHERE {where}", params

    @staticmethod
    def _clean(row: Row) -> Row:
        for key in ("views", "viewers", "watch_ms", "completions", "bytes", "videos", "count"):
            if key in row:
                row[key] = _int(row[key])
        return row

    def totals(self, f: Filters) -> Row:
        empty = {"views": 0, "viewers": 0, "watch_ms": 0, "completions": 0, "bytes": 0}
        if f.matches_nothing:
            return empty
        metrics, source, params = self._metrics_source(f)
        rows = self.query(f"SELECT {metrics} FROM {source}", **params)
        return self._clean(rows[0]) if rows else empty

    def daily(self, f: Filters) -> list[Row]:
        if f.matches_nothing:
            return []
        metrics, source, params = self._metrics_source(f)
        day = "toDate(ts)" if f.user_id else "day"
        rows = self.query(
            f"SELECT {day} AS d, {metrics} FROM {source} GROUP BY d ORDER BY d", **params
        )
        out = []
        for r in rows:
            r["day"] = r.pop("d")
            out.append(self._clean(r))
        return [r for r in out if r["views"] or r["watch_ms"] or r["viewers"] or r["bytes"]]

    def videos(self, f: Filters, limit: int = 500) -> list[Row]:
        if f.matches_nothing:
            return []
        metrics, source, params = self._metrics_source(f)
        rows = self.query(
            f"SELECT video_id, {metrics} FROM {source} GROUP BY video_id "
            "ORDER BY views DESC, watch_ms DESC, video_id LIMIT {limit:UInt32}",
            limit=limit,
            **params,
        )
        return [self._clean(r) for r in rows]

    def heatmap(self, f: Filters, video_id: str) -> list[Row]:
        if f.matches_nothing:
            return []
        if f.user_id:
            where, params = self._where(f)
            sql = (
                "SELECT toUInt32(intDiv(toUInt32(greatest(position, 0)), 5) * 5) AS bucket, "
                "count() AS views FROM {db}.playback_events "
                f"WHERE {where} AND video_id = {{video:String}} AND event = 'heartbeat' "
                "GROUP BY bucket ORDER BY bucket"
            )
        else:
            where, params = self._where(f, day_column="day")
            sql = (
                "SELECT bucket, sum(views) AS views FROM {db}.video_heatmap "
                f"WHERE {where} AND video_id = {{video:String}} GROUP BY bucket ORDER BY bucket"
            )
        rows = self.query(sql, video=video_id, **params)
        return [{"bucket": _int(r["bucket"]), "views": _int(r["views"])} for r in rows]

    def users(self, f: Filters, limit: int = 500) -> list[Row]:
        if f.matches_nothing:
            return []
        where, params = self._where(f, day_column="day")
        rows = self.query(
            "SELECT user_id, sum(views) AS views, uniqExact(video_id) AS videos, "
            "sum(watch_ms) AS watch_ms, max(last_seen) AS last_seen "
            f"FROM {{db}}.user_watch_daily WHERE {where} GROUP BY user_id "
            "ORDER BY watch_ms DESC, user_id LIMIT {limit:UInt32}",
            limit=limit,
            **params,
        )
        return [self._clean(r) for r in rows]

    def user_videos(self, f: Filters, user_id: str) -> list[Row]:
        if f.matches_nothing:
            return []
        where, params = self._where(f, day_column="day")
        rows = self.query(
            "SELECT video_id, sum(views) AS views, sum(watch_ms) AS watch_ms, "
            "max(last_seen) AS last_seen "
            f"FROM {{db}}.user_watch_daily WHERE {where} AND user_id = {{uid:String}} "
            "GROUP BY video_id ORDER BY watch_ms DESC, video_id",
            uid=user_id,
            **params,
        )
        return [self._clean(r) for r in rows]

    def breakdown(self, f: Filters, dimension: str) -> list[Row]:
        if dimension not in DIMENSIONS:
            raise ValueError(f"Unknown dimension {dimension!r}")
        if f.matches_nothing:
            return []
        where, params = self._where(f)
        rows = self.query(
            f"SELECT {dimension} AS key, countIf(event = 'start') AS views, "
            f"sum(watched_ms) AS watch_ms FROM {{db}}.playback_events WHERE {where} "
            "GROUP BY key HAVING views > 0 OR watch_ms > 0 ORDER BY views DESC, key",
            **params,
        )
        return [
            {"key": r["key"], "views": _int(r["views"]), "watch_ms": _int(r["watch_ms"])}
            for r in rows
        ]

    def security_reasons(self, f: Filters) -> list[Row]:
        if f.matches_nothing:
            return []
        where, params = self._where(f)
        rows = self.query(
            "SELECT reason, count() AS count FROM {db}.security_events "
            f"WHERE {where} AND blocked = 1 GROUP BY reason ORDER BY count DESC, reason",
            **params,
        )
        return [self._clean(r) for r in rows]

    def security_daily(self, f: Filters) -> list[Row]:
        if f.matches_nothing:
            return []
        where, params = self._where(f)
        rows = self.query(
            "SELECT toDate(ts) AS day, count() AS count FROM {db}.security_events "
            f"WHERE {where} AND blocked = 1 GROUP BY day ORDER BY day",
            **params,
        )
        return [self._clean(r) for r in rows]

    def blocked_by_viewer(self, f: Filters) -> dict[str, int]:
        if f.matches_nothing:
            return {}
        where, params = self._where(f)
        rows = self.query(
            "SELECT viewer, count() AS n FROM {db}.security_events "
            f"WHERE {where} AND blocked = 1 GROUP BY viewer",
            **params,
        )
        return {r["viewer"]: _int(r["n"]) for r in rows}

    # ------------------------------------------------------------------ piracy rules

    def active_orgs(self, since: datetime) -> list[str]:
        rows = self.query(
            "SELECT DISTINCT org_id FROM ("
            " SELECT org_id FROM {db}.playback_events"
            "  WHERE ts >= fromUnixTimestamp64Milli({since:Int64})"
            " UNION ALL"
            " SELECT org_id FROM {db}.security_events"
            "  WHERE ts >= fromUnixTimestamp64Milli({since:Int64})"
            ") ORDER BY org_id",
            since=_ms(since),
        )
        return [str(r["org_id"]) for r in rows]

    def user_spread(
        self, org_id: str, since: datetime, max_ips: int, max_countries: int
    ) -> list[Row]:
        rows = self.query(
            "SELECT user_id, uniqExact(ip) AS ips, uniqExactIf(country, country != '') AS countries,"
            " arraySort(groupUniqArray(20)(ip)) AS ip_list,"
            " arraySort(groupUniqArrayIf(20)(country, country != '')) AS country_list "
            "FROM {db}.playback_events "
            "WHERE org_id = {org:UUID} AND event = 'session' AND user_id != '' "
            "AND ts >= fromUnixTimestamp64Milli({since:Int64}) "
            "GROUP BY user_id HAVING ips > {max_ips:UInt32} OR countries > {max_countries:UInt32} "
            "ORDER BY user_id",
            org=org_id,
            since=_ms(since),
            max_ips=max_ips,
            max_countries=max_countries,
        )
        return [
            {
                "user_id": r["user_id"],
                "ips": _int(r["ips"]),
                "countries": _int(r["countries"]),
                "ip_list": [ip for ip in r["ip_list"] if ip],
                "country_list": list(r["country_list"]),
            }
            for r in rows
        ]

    def license_failures(self, org_id: str, since: datetime, min_count: int) -> list[Row]:
        rows = self.query(
            "SELECT session_id, max(user_id) AS user_id, max(ip) AS ip, max(video_id) AS video_id,"
            " count() AS n FROM {db}.security_events "
            "WHERE org_id = {org:UUID} AND reason = 'license_refused' AND session_id != '' "
            "AND ts >= fromUnixTimestamp64Milli({since:Int64}) "
            "GROUP BY session_id HAVING n >= {min:UInt32} ORDER BY session_id",
            org=org_id,
            since=_ms(since),
            min=min_count,
        )
        for r in rows:
            r["count"] = _int(r.pop("n"))
        return rows

    def sessions_without_license(self, org_id: str, since: datetime, until: datetime) -> list[Row]:
        rows = self.query(
            "SELECT session_id, max(user_id) AS user_id, max(ip) AS ip, max(country) AS country,"
            " max(video_id) AS video_id, max(device_fingerprint) AS device_fingerprint,"
            " minIf(ts, event = 'manifest') AS first_manifest "
            "FROM {db}.playback_events "
            "WHERE org_id = {org:UUID} AND event IN ('manifest', 'license') "
            "AND ts >= fromUnixTimestamp64Milli({since:Int64}) "
            "GROUP BY session_id "
            "HAVING countIf(event = 'manifest') > 0 AND countIf(event = 'license') = 0 "
            "AND first_manifest < fromUnixTimestamp64Milli({until:Int64}) "
            "ORDER BY first_manifest",
            org=org_id,
            since=_ms(since),
            until=_ms(until),
        )
        for r in rows:
            r["ts"] = r.pop("first_manifest")
        return rows

    def watch_ms_by_user(
        self, org_id: str, video_ids: tuple[str, ...], since: datetime
    ) -> dict[str, int]:
        if not video_ids:
            return {}
        rows = self.query(
            "SELECT user_id, sum(watch_ms) AS watch_ms FROM {db}.user_watch_daily "
            "WHERE org_id = {org:UUID} AND video_id IN {videos:Array(String)} "
            "AND day >= {start:Date} GROUP BY user_id HAVING watch_ms > 0",
            org=org_id,
            videos=list(video_ids),
            start=since.date() if isinstance(since, datetime) else date.fromisoformat(since),
        )
        return {r["user_id"]: _int(r["watch_ms"]) for r in rows}

    def viewer_sessions(
        self, org_id: str, viewer: str, since: datetime, limit: int = 200
    ) -> list[Row]:
        return self.query(
            "SELECT session_id, video_id, ip, country, device, browser, os, device_fingerprint, ts"
            " FROM {db}.playback_events WHERE org_id = {org:UUID} AND viewer = {viewer:String}"
            " AND event = 'session' AND ts >= fromUnixTimestamp64Milli({since:Int64})"
            " ORDER BY ts DESC LIMIT {limit:UInt32}",
            org=org_id,
            viewer=viewer,
            since=_ms(since),
            limit=limit,
        )
