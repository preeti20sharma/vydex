"""Dashboard analytics: request filters to store queries to response payloads.

Every tab takes the same filters: ``start`` and ``end`` (``YYYY-MM-DD``, UTC, default the last
30 days), ``folder`` (a folder id, subfolders included), ``video`` (a video id) and ``user_id``.
The start date is moved forward to the plan's analytics retention (``range.clamped``).

Series have one point per day, zeros included. Watch time is in seconds, bandwidth in bytes.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta
from typing import TYPE_CHECKING, Any

from django.utils import timezone

from apps.core.exceptions import ServiceError

from . import gating, piracy
from .store import Filters, get_store

if TYPE_CHECKING:
    from apps.accounts.models import Organization
    from apps.videos.models import Video

DEFAULT_DAYS = 30
MAX_DAYS = 400
REASON_LABELS = {
    "domain_not_allowed": "Site not on the video's whitelist",
    "org_domain_not_allowed": "Site not on the account whitelist",
    "domain_unknown": "Embedding site unknown",
    "otp_reused": "OTP reused",
    "ip_not_allowed": "IP address not allowed",
    "country_not_allowed": "Country not allowed",
    "country_unknown": "Country unknown",
    "blocked": "Blocked viewer",
    "concurrent_limit": "Concurrent session limit",
    "license_refused": "License request refused",
}


def bad(code: str, message: str, status: int = 400) -> ServiceError:
    return ServiceError(code, message, status)


@dataclass(frozen=True)
class Query:
    filters: Filters
    clamped: bool
    video: Video | None = None

    def range(self) -> dict[str, Any]:
        return {"start": self.filters.start, "end": self.filters.end, "clamped": self.clamped}

    def days(self) -> list[date]:
        f = self.filters
        return [f.start + timedelta(days=i) for i in range((f.end - f.start).days + 1)]


def _date(value: Any, name: str) -> date | None:
    if value in (None, ""):
        return None
    try:
        return date.fromisoformat(str(value))
    except ValueError as exc:
        raise bad("invalid_date", f"{name} must be a date like 2026-01-31.") from exc


def parse(org: Organization, params: Any, *, default_days: int = DEFAULT_DAYS) -> Query:
    from apps.videos.models import Folder, Video

    today = timezone.now().date()
    end = _date(params.get("end"), "end") or today
    start = _date(params.get("start"), "start") or end - timedelta(days=default_days - 1)
    end = min(end, today)
    if start > end:
        raise bad("invalid_range", "start must be on or before end.")
    if (end - start).days >= MAX_DAYS:
        raise bad("invalid_range", f"Pick a range of up to {MAX_DAYS} days.")
    oldest = today - timedelta(days=gating.retention_days(org) - 1)
    clamped = start < oldest
    start = max(start, oldest)
    if start > end:
        start = end
    video_ids: tuple[str, ...] | None = None
    video = None
    folder_param = params.get("folder")
    if folder_param not in (None, ""):
        try:
            folder = Folder.objects.filter(pk=int(folder_param)).first()
        except (TypeError, ValueError):
            folder = None
        if folder is None:
            raise bad("folder_not_found", "No folder with this id.", 404)
        video_ids = piracy.folder_video_ids(org.pk, folder.pk)
    video_param = params.get("video")
    if video_param not in (None, ""):
        video = Video.objects.filter(public_id=str(video_param)).first()
        if video is None:
            raise bad("video_not_found", "No video with this id.", 404)
        video_ids = (video.public_id,) if video_ids is None or video.public_id in video_ids else ()
    user_id = str(params.get("user_id") or "").strip()[:128] or None
    filters = Filters(
        org_id=str(org.pk), start=start, end=end, video_ids=video_ids, user_id=user_id
    )
    return Query(filters=filters, clamped=clamped, video=video)


def envelope(org: Organization, feature: str | None, build: Any, sample: Any) -> dict[str, Any]:
    """``{gated: false, data}`` or, when the plan lacks ``feature``, ``{gated: true, feature,
    required_plan, sample}`` with made-up data of the same shape for a blurred preview."""
    if feature is None or gating.has(org, feature):
        return {"gated": False, "feature": feature, "required_plan": None, "data": build()}
    return {
        "gated": True,
        "feature": feature,
        "required_plan": gating.required_plan(feature),
        "sample": sample(),
    }


def _hours(ms: int) -> float:
    return round(ms / 3_600_000, 2)


def _seconds(ms: int) -> int:
    return int(ms // 1000)


# ============================================================================= storage


def storage_series(org: Organization, days: list[date]) -> dict[date, int]:
    """Storage held on each day, rebuilt from when videos were added and trashed (the meter
    counts every rendition; see README "Video library")."""
    from apps.videos.models import Video

    videos = Video.unscoped.filter(organization=org, storage_bytes__gt=0).values_list(
        "created_at", "deleted_at", "storage_bytes"
    )
    out = dict.fromkeys(days, 0)
    for created, deleted, size in videos:
        for day in days:
            if created.date() <= day and (deleted is None or deleted.date() > day):
                out[day] += int(size)
    return out


def storage_now(org: Organization) -> int:
    from django.db.models import Sum

    from apps.videos.models import Video

    total = Video.unscoped.filter(organization=org, deleted_at=None).aggregate(
        s=Sum("storage_bytes")
    )["s"]
    return int(total or 0)


# ============================================================================= tabs


def overview(org: Organization) -> dict[str, Any]:
    today = timezone.now().date()
    q = parse(org, {"start": (today - timedelta(days=29)).isoformat(), "end": today.isoformat()})
    store = get_store()
    f = q.filters
    daily = {r["day"]: r for r in store.daily(f)}
    blocked = {r["day"]: r["count"] for r in store.security_daily(f)}
    totals = store.totals(f)
    series = []
    for day in q.days():
        r = daily.get(day, {})
        series.append(
            {
                "date": day,
                "views": r.get("views", 0),
                "watch_hours": _hours(r.get("watch_ms", 0)),
                "bandwidth_bytes": r.get("bytes", 0),
                "blocked": blocked.get(day, 0),
            }
        )
    return {
        "range": q.range(),
        "empty": not daily and not blocked,
        "totals": {
            "views": totals["views"],
            "viewers": totals["viewers"],
            "watch_hours": _hours(totals["watch_ms"]),
            "bandwidth_bytes": totals["bytes"],
            "storage_bytes": storage_now(org),
            "blocked": sum(blocked.values()),
        },
        "series": series,
    }


def bandwidth(org: Organization, q: Query) -> dict[str, Any]:
    store = get_store()
    daily = {r["day"]: r for r in store.daily(q.filters)}
    storage = storage_series(org, q.days())
    rows = [
        {
            "date": day,
            "bandwidth_bytes": daily.get(day, {}).get("bytes", 0),
            "storage_bytes": storage[day],
            "views": daily.get(day, {}).get("views", 0),
        }
        for day in q.days()
    ]
    return {
        "range": q.range(),
        "totals": {
            "bandwidth_bytes": sum(r["bandwidth_bytes"] for r in rows),
            "storage_bytes": storage_now(org),
            "views": sum(r["views"] for r in rows),
        },
        "rows": rows,
    }


def _video_meta(org: Organization, ids: list[str]) -> dict[str, dict[str, Any]]:
    from apps.videos.models import Video

    rows = Video.unscoped.filter(organization=org, public_id__in=ids).select_related("folder")
    return {
        v.public_id: {
            "title": v.title,
            "duration": v.duration,
            "folder": v.folder.name if v.folder else None,
            "deleted": v.deleted_at is not None,
        }
        for v in rows
    }


def _video_stats(r: dict[str, Any], duration: float | None) -> dict[str, Any]:
    views = r.get("views", 0)
    return {
        "views": views,
        "viewers": r.get("viewers", 0),
        "watch_seconds": _seconds(r.get("watch_ms", 0)),
        "avg_watch_seconds": round(r.get("watch_ms", 0) / 1000 / views, 1) if views else 0.0,
        "completions": r.get("completions", 0),
        "completion_rate": round(min(1.0, r.get("completions", 0) / views), 4) if views else 0.0,
        "bandwidth_bytes": r.get("bytes", 0),
    }


def video_usage(org: Organization, q: Query, limit: int = 200) -> dict[str, Any]:
    rows = get_store().videos(q.filters, limit=limit)
    meta = _video_meta(org, [r["video_id"] for r in rows])
    return {
        "range": q.range(),
        "rows": [
            {
                "video_id": r["video_id"],
                "title": meta.get(r["video_id"], {}).get("title", "Deleted video"),
                "folder": meta.get(r["video_id"], {}).get("folder"),
                "duration": meta.get(r["video_id"], {}).get("duration"),
                **_video_stats(r, meta.get(r["video_id"], {}).get("duration")),
            }
            for r in rows
        ],
    }


def views(org: Organization, q: Query) -> dict[str, Any]:
    store = get_store()
    daily = {r["day"]: r for r in store.daily(q.filters)}
    totals = store.totals(q.filters)
    return {
        "range": q.range(),
        "totals": {
            "views": totals["views"],
            "viewers": totals["viewers"],
            "watch_seconds": _seconds(totals["watch_ms"]),
            "completions": totals["completions"],
        },
        "series": [
            {
                "date": day,
                "views": daily.get(day, {}).get("views", 0),
                "viewers": daily.get(day, {}).get("viewers", 0),
                "watch_seconds": _seconds(daily.get(day, {}).get("watch_ms", 0)),
                "completions": daily.get(day, {}).get("completions", 0),
            }
            for day in q.days()
        ],
    }


def video_detail(org: Organization, q: Query, video: Video) -> dict[str, Any]:
    store = get_store()
    f = Filters(
        org_id=q.filters.org_id,
        start=q.filters.start,
        end=q.filters.end,
        video_ids=(video.public_id,),
        user_id=q.filters.user_id,
    )
    daily = {r["day"]: r for r in store.daily(f)}
    buckets = {r["bucket"]: r["views"] for r in store.heatmap(f, video.public_id)}
    last = int((video.duration or 0) // 5) * 5
    if buckets:
        last = max(last, max(buckets))
    return {
        "range": q.range(),
        "video": {"id": video.public_id, "title": video.title, "duration": video.duration},
        "totals": _video_stats(store.totals(f), video.duration),
        "series": [
            {
                "date": day,
                "views": daily.get(day, {}).get("views", 0),
                "watch_seconds": _seconds(daily.get(day, {}).get("watch_ms", 0)),
                "completions": daily.get(day, {}).get("completions", 0),
            }
            for day in q.days()
        ],
        "heatmap": (
            [{"start": b, "views": buckets.get(b, 0)} for b in range(0, last + 1, 5)]
            if (buckets or video.duration)
            else []
        ),
    }


def watch_time(org: Organization, q: Query, limit: int = 500) -> dict[str, Any]:
    rows = get_store().users(q.filters, limit=limit)
    return {
        "range": q.range(),
        "rows": [
            {
                "user_id": r["user_id"],
                "views": r["views"],
                "videos": r["videos"],
                "watch_seconds": _seconds(r["watch_ms"]),
                "last_seen": r["last_seen"],
            }
            for r in rows
        ],
    }


def devices(org: Organization, q: Query) -> dict[str, Any]:
    store = get_store()
    out: dict[str, Any] = {"range": q.range()}
    for dimension, name in (
        ("device", "devices"),
        ("browser", "browsers"),
        ("os", "os"),
        ("country", "countries"),
    ):
        rows = store.breakdown(q.filters, dimension)
        total = sum(r["views"] for r in rows) or 1
        out[name] = [
            {
                "key": r["key"] or "unknown",
                "views": r["views"],
                "watch_seconds": _seconds(r["watch_ms"]),
                "share": round(r["views"] / total, 4),
            }
            for r in rows
        ]
    return out


def blocked(org: Organization, q: Query) -> dict[str, Any]:
    store = get_store()
    reasons = store.security_reasons(q.filters)
    daily = {r["day"]: r["count"] for r in store.security_daily(q.filters)}
    return {
        "range": q.range(),
        "total": sum(r["count"] for r in reasons),
        "reasons": [
            {
                "reason": r["reason"],
                "label": REASON_LABELS.get(r["reason"], r["reason"].replace("_", " ").capitalize()),
                "count": r["count"],
            }
            for r in reasons
        ],
        "series": [{"date": day, "count": daily.get(day, 0)} for day in q.days()],
    }


# ============================================================================= public API


def public_video(org: Organization, video: Video, q: Query) -> dict[str, Any]:
    detail = video_detail(org, q, video)
    totals = detail["totals"]
    return {
        "videoId": video.public_id,
        "title": video.title,
        "start": q.filters.start,
        "end": q.filters.end,
        "views": totals["views"],
        "viewers": totals["viewers"],
        "watchSeconds": totals["watch_seconds"],
        "avgWatchSeconds": totals["avg_watch_seconds"],
        "completionRate": totals["completion_rate"],
        "bandwidthBytes": totals["bandwidth_bytes"],
        "daily": [
            {"date": p["date"], "views": p["views"], "watchSeconds": p["watch_seconds"]}
            for p in detail["series"]
        ],
        "heatmap": detail["heatmap"],
    }


def public_user(org: Organization, user_id: str, q: Query) -> dict[str, Any] | None:
    f = Filters(org_id=q.filters.org_id, start=q.filters.start, end=q.filters.end)
    rows = get_store().user_videos(f, user_id)
    if not rows:
        return None
    meta = _video_meta(org, [r["video_id"] for r in rows])
    entity = piracy.blocked_entity(org.pk, user_id, None)
    return {
        "userId": user_id,
        "start": q.filters.start,
        "end": q.filters.end,
        "views": sum(r["views"] for r in rows),
        "watchSeconds": _seconds(sum(r["watch_ms"] for r in rows)),
        "lastSeen": max(r["last_seen"] for r in rows),
        "blocked": entity is not None,
        "videos": [
            {
                "videoId": r["video_id"],
                "title": meta.get(r["video_id"], {}).get("title", "Deleted video"),
                "views": r["views"],
                "watchSeconds": _seconds(r["watch_ms"]),
                "lastSeen": r["last_seen"],
            }
            for r in rows
        ],
    }
