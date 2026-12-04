"""Public API usage per key per day, for the Developers page chart."""

from __future__ import annotations

from datetime import date, timedelta
from typing import Any

from django.db import IntegrityError, transaction
from django.db.models import F
from django.utils import timezone

from .models import ApiKey, ApiUsageDaily

DAYS = 30


def record(key: ApiKey, status_code: int, day: date | None = None) -> None:
    """Count one request (an error at 4xx/5xx; 429 also counts as throttled)."""
    day = day or timezone.now().date()
    error = 1 if status_code >= 400 else 0
    throttled = 1 if status_code == 429 else 0
    changes = {
        "requests": F("requests") + 1,
        "errors": F("errors") + error,
        "throttled": F("throttled") + throttled,
    }
    rows = ApiUsageDaily.unscoped.filter(api_key=key, date=day)
    if rows.update(**changes):
        return
    try:
        with transaction.atomic():
            ApiUsageDaily.unscoped.create(
                organization_id=key.organization_id,
                api_key=key,
                date=day,
                requests=1,
                errors=error,
                throttled=throttled,
            )
    except IntegrityError:  # another request created today's row first
        rows.update(**changes)


def _zero(day: date) -> dict[str, Any]:
    return {"date": day, "requests": 0, "errors": 0, "throttled": 0}


def report(today: date | None = None, days: int = DAYS) -> dict[str, Any]:
    """The last ``days`` days (today included) of the active organization, per key and in total.

    Every series has one point per day, zeros included, so it can be charted as is."""
    today = today or timezone.now().date()
    start = today - timedelta(days=days - 1)
    dates = [start + timedelta(days=i) for i in range(days)]
    rows = ApiUsageDaily.objects.filter(date__gte=start, date__lte=today).select_related("api_key")
    total = {d: _zero(d) for d in dates}
    per_key: dict[int, dict[str, Any]] = {}
    for row in rows:
        entry = per_key.setdefault(
            row.api_key_id,
            {
                "id": row.api_key_id,
                "name": row.api_key.name,
                "prefix": row.api_key.prefix,
                "level": row.api_key.level,
                "is_active": row.api_key.is_active,
                "days": {d: _zero(d) for d in dates},
            },
        )
        for bucket in (entry["days"][row.date], total[row.date]):
            bucket["requests"] += row.requests
            bucket["errors"] += row.errors
            bucket["throttled"] += row.throttled

    def totals(points: list[dict[str, Any]]) -> dict[str, int]:
        return {k: sum(p[k] for p in points) for k in ("requests", "errors", "throttled")}

    keys = []
    for entry in sorted(per_key.values(), key=lambda e: e["name"].lower()):
        series = list(entry.pop("days").values())
        keys.append({**entry, "series": series, "totals": totals(series)})
    series = list(total.values())
    return {
        "start": start,
        "end": today,
        "total": series,
        "totals": totals(series),
        "keys": keys,
    }
