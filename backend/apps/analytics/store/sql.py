"""The SQL event store: Django models in Postgres or SQLite, for local development and tests.

It answers every query by aggregating the raw event tables, which is fine for development
volumes. Production uses ``ClickHouseStore``, which reads materialized rollups instead.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from django.db.models import Count, F, Max, Min, Q, QuerySet, Sum
from django.db.models.functions import Floor, TruncDate

from ..models import PlaybackEvent, SecurityEvent
from .base import DIMENSIONS, HEATMAP_BUCKET, Filters, PlaybackRow, Row, SecurityRow

START = Q(event="start")
ENDED = Q(event="ended")


def _num(value: Any) -> int:
    return int(value or 0)


class SqlStore:
    name = "sql"

    # ------------------------------------------------------------------ writing

    def insert_playback(self, rows: list[PlaybackRow]) -> None:
        PlaybackEvent.objects.bulk_create(
            [PlaybackEvent(**r.__dict__) for r in rows], batch_size=1000
        )

    def insert_security(self, rows: list[SecurityRow]) -> None:
        SecurityEvent.objects.bulk_create([SecurityEvent(**r.__dict__) for r in rows], 1000)

    def delete_org(self, org_id: str) -> None:
        PlaybackEvent.objects.filter(org_id=org_id).delete()
        SecurityEvent.objects.filter(org_id=org_id).delete()

    def has_events(self, org_id: str) -> bool:
        return PlaybackEvent.objects.filter(org_id=org_id).exists()

    # ------------------------------------------------------------------ helpers

    def _events(self, f: Filters) -> QuerySet[PlaybackEvent]:
        qs = PlaybackEvent.objects.filter(org_id=f.org_id, ts__gte=f.since, ts__lt=f.until)
        if f.video_ids is not None:
            qs = qs.filter(video_id__in=f.video_ids)
        if f.user_id:
            qs = qs.filter(user_id=f.user_id)
        return qs

    def _security(self, f: Filters) -> QuerySet[SecurityEvent]:
        qs = SecurityEvent.objects.filter(
            org_id=f.org_id, ts__gte=f.since, ts__lt=f.until, blocked=True
        )
        if f.video_ids is not None:
            qs = qs.filter(video_id__in=f.video_ids)
        if f.user_id:
            qs = qs.filter(user_id=f.user_id)
        return qs

    @staticmethod
    def _metrics() -> dict[str, Any]:
        return {
            "views": Count("id", filter=START),
            "viewers": Count("viewer", distinct=True),
            "watch_ms": Sum("watched_ms"),
            "completions": Count("id", filter=ENDED),
            "bytes": Sum("bytes_estimate"),
        }

    @staticmethod
    def _clean(row: dict[str, Any]) -> Row:
        for key in ("views", "viewers", "watch_ms", "completions", "bytes", "videos", "count"):
            if key in row:
                row[key] = _num(row[key])
        return row

    # ------------------------------------------------------------------ dashboards

    def totals(self, f: Filters) -> Row:
        if f.matches_nothing:
            return {"views": 0, "viewers": 0, "watch_ms": 0, "completions": 0, "bytes": 0}
        return self._clean(dict(self._events(f).aggregate(**self._metrics())))

    def daily(self, f: Filters) -> list[Row]:
        if f.matches_nothing:
            return []
        rows = (
            self._events(f)
            .annotate(day=TruncDate("ts"))
            .values("day")
            .annotate(**self._metrics())
            .order_by("day")
        )
        return [self._clean(dict(r)) for r in rows]

    def videos(self, f: Filters, limit: int = 500) -> list[Row]:
        if f.matches_nothing:
            return []
        rows = (
            self._events(f)
            .values("video_id")
            .annotate(**self._metrics())
            .order_by("-views", "-watch_ms", "video_id")[:limit]
        )
        return [self._clean(dict(r)) for r in rows]

    def heatmap(self, f: Filters, video_id: str) -> list[Row]:
        if f.matches_nothing:
            return []
        rows = (
            self._events(f)
            .filter(video_id=video_id, event="heartbeat")
            .annotate(slot=Floor(F("position") / HEATMAP_BUCKET))
            .values("slot")
            .annotate(views=Count("id"))
            .order_by("slot")
        )
        return [
            {"bucket": max(0, int(r["slot"])) * HEATMAP_BUCKET, "views": _num(r["views"])}
            for r in rows
        ]

    def users(self, f: Filters, limit: int = 500) -> list[Row]:
        if f.matches_nothing:
            return []
        rows = (
            self._events(f)
            .exclude(user_id="")
            .values("user_id")
            .annotate(
                views=Count("id", filter=START),
                videos=Count("video_id", distinct=True),
                watch_ms=Sum("watched_ms"),
                last_seen=Max("ts"),
            )
            .order_by("-watch_ms", "user_id")[:limit]
        )
        return [self._clean(dict(r)) for r in rows]

    def user_videos(self, f: Filters, user_id: str) -> list[Row]:
        if f.matches_nothing:
            return []
        rows = (
            self._events(f)
            .filter(user_id=user_id)
            .values("video_id")
            .annotate(
                views=Count("id", filter=START), watch_ms=Sum("watched_ms"), last_seen=Max("ts")
            )
            .order_by("-watch_ms", "video_id")
        )
        return [self._clean(dict(r)) for r in rows]

    def breakdown(self, f: Filters, dimension: str) -> list[Row]:
        if dimension not in DIMENSIONS:
            raise ValueError(f"Unknown dimension {dimension!r}")
        if f.matches_nothing:
            return []
        rows = (
            self._events(f)
            .values(dimension)
            .annotate(views=Count("id", filter=START), watch_ms=Sum("watched_ms"))
            .order_by("-views", dimension)
        )
        return [
            {"key": r[dimension], "views": _num(r["views"]), "watch_ms": _num(r["watch_ms"])}
            for r in rows
            if _num(r["views"]) or _num(r["watch_ms"])
        ]

    def security_reasons(self, f: Filters) -> list[Row]:
        if f.matches_nothing:
            return []
        rows = self._security(f).values("reason").annotate(count=Count("id"))
        return sorted(
            (self._clean(dict(r)) for r in rows), key=lambda r: (-r["count"], r["reason"])
        )

    def security_daily(self, f: Filters) -> list[Row]:
        if f.matches_nothing:
            return []
        rows = (
            self._security(f)
            .annotate(day=TruncDate("ts"))
            .values("day")
            .annotate(count=Count("id"))
            .order_by("day")
        )
        return [self._clean(dict(r)) for r in rows]

    def blocked_by_viewer(self, f: Filters) -> dict[str, int]:
        if f.matches_nothing:
            return {}
        rows = self._security(f).values("viewer").annotate(count=Count("id")).order_by()
        return {r["viewer"]: _num(r["count"]) for r in rows}

    # ------------------------------------------------------------------ piracy rules

    def active_orgs(self, since: datetime) -> list[str]:
        orgs = set(
            PlaybackEvent.objects.filter(ts__gte=since).values_list("org_id", flat=True).distinct()
        )
        orgs |= set(
            SecurityEvent.objects.filter(ts__gte=since).values_list("org_id", flat=True).distinct()
        )
        return sorted(str(o) for o in orgs)

    def user_spread(
        self, org_id: str, since: datetime, max_ips: int, max_countries: int
    ) -> list[Row]:
        sessions = PlaybackEvent.objects.filter(
            org_id=org_id, ts__gte=since, event="session"
        ).exclude(user_id="")
        counted = (
            sessions.values("user_id")
            .annotate(
                ips=Count("ip", distinct=True),
                countries=Count("country", distinct=True, filter=~Q(country="")),
            )
            .filter(Q(ips__gt=max_ips) | Q(countries__gt=max_countries))
            .order_by("user_id")
        )
        out = []
        for row in counted:
            pairs = sessions.filter(user_id=row["user_id"]).values_list("ip", "country").distinct()
            out.append(
                {
                    "user_id": row["user_id"],
                    "ips": _num(row["ips"]),
                    "countries": _num(row["countries"]),
                    "ip_list": sorted({ip for ip, _ in pairs if ip})[:20],
                    "country_list": sorted({c for _, c in pairs if c})[:20],
                }
            )
        return out

    def license_failures(self, org_id: str, since: datetime, min_count: int) -> list[Row]:
        rows = (
            SecurityEvent.objects.filter(org_id=org_id, ts__gte=since, reason="license_refused")
            .exclude(session_id="")
            .values("session_id")
            .annotate(
                count=Count("id"),
                user_id=Max("user_id"),
                ip=Max("ip"),
                video_id=Max("video_id"),
            )
            .filter(count__gte=min_count)
            .order_by("session_id")
        )
        return [self._clean(dict(r)) for r in rows]

    def sessions_without_license(self, org_id: str, since: datetime, until: datetime) -> list[Row]:
        rows = (
            PlaybackEvent.objects.filter(
                org_id=org_id, ts__gte=since, event__in=("manifest", "license")
            )
            .values("session_id")
            .annotate(
                manifests=Count("id", filter=Q(event="manifest")),
                licenses=Count("id", filter=Q(event="license")),
                ts=Min("ts", filter=Q(event="manifest")),
                user_id=Max("user_id"),
                ip=Max("ip"),
                country=Max("country"),
                video_id=Max("video_id"),
                device_fingerprint=Max("device_fingerprint"),
            )
            .filter(manifests__gt=0, licenses=0, ts__lt=until)
            .order_by("ts")
        )
        keys = ("session_id", "user_id", "ip", "country", "video_id", "device_fingerprint", "ts")
        return [{k: r[k] for k in keys} for r in rows]

    def watch_ms_by_user(
        self, org_id: str, video_ids: tuple[str, ...], since: datetime
    ) -> dict[str, int]:
        if not video_ids:
            return {}
        rows = (
            PlaybackEvent.objects.filter(org_id=org_id, ts__gte=since, video_id__in=video_ids)
            .exclude(user_id="")
            .values("user_id")
            .annotate(watch_ms=Sum("watched_ms"))
        )
        return {r["user_id"]: _num(r["watch_ms"]) for r in rows if _num(r["watch_ms"])}

    def viewer_sessions(
        self, org_id: str, viewer: str, since: datetime, limit: int = 200
    ) -> list[Row]:
        rows = (
            PlaybackEvent.objects.filter(
                org_id=org_id, viewer=viewer, event="session", ts__gte=since
            )
            .order_by("-ts")
            .values(
                "session_id",
                "video_id",
                "ip",
                "country",
                "device",
                "browser",
                "os",
                "device_fingerprint",
                "ts",
            )[:limit]
        )
        return [dict(r) for r in rows]
