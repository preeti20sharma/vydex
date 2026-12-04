"""Public API usage per key per day, for the Developers page chart.

**Buffering.** Counting a request must not cost a database write on the request path. With
``API_USAGE_BUFFER`` on (Docker, production) :func:`record` is one Redis ``HINCRBY`` per counter
into a hash, and ``workers.maintenance.flush_api_usage`` (Celery Beat, every
``API_USAGE_FLUSH_SECONDS``) renames the hash away atomically and adds its totals to
``ApiUsageDaily`` with one ``UPDATE`` (or ``INSERT``) per key and day. Two flushers never take the
same counts, and a failed write puts the counts back. :func:`report` adds the counts that are still
waiting, so the chart is never behind. Without Redis an in-process dict stands in (one process
only). With the setting off (local development, tests) each request updates its row at once.
"""

from __future__ import annotations

import threading
import uuid
from collections import Counter
from datetime import date, timedelta
from typing import Any

from django.conf import settings
from django.core.cache import cache
from django.db import IntegrityError, transaction
from django.db.models import F
from django.utils import timezone

from .models import ApiKey, ApiUsageDaily

DAYS = 30
METRICS = ("requests", "errors", "throttled")

# (api_key_id, organization_id, iso day, metric) -> count
Field = tuple[int, str, str, str]

_lock = threading.Lock()
_local: Counter[Field] = Counter()


def _redis() -> Any | None:
    from apps.analytics.buffer import _redis as connection

    return connection()


def _pending_key() -> str:
    return cache.make_key("api_usage:pending")


def _encode(field: Field) -> str:
    return ":".join(str(part) for part in field)


def _decode(raw: bytes | str) -> Field:
    text = raw.decode() if isinstance(raw, bytes) else raw
    key_id, org_id, day, metric = text.split(":")
    return int(key_id), org_id, day, metric


def record(key: ApiKey, status_code: int, day: date | None = None) -> None:
    """Count one request (an error at 4xx/5xx; 429 also counts as throttled)."""
    day = day or timezone.now().date()
    counts = {
        "requests": 1,
        "errors": 1 if status_code >= 400 else 0,
        "throttled": 1 if status_code == 429 else 0,
    }
    if not settings.API_USAGE_BUFFER:
        _apply(key.pk, key.organization_id, day, counts)
        return
    fields = {
        (key.pk, str(key.organization_id), day.isoformat(), metric): n
        for metric, n in counts.items()
        if n
    }
    _push(fields)


def _push(fields: dict[Field, int]) -> None:
    client = _redis()
    if client is not None:
        pipe = client.pipeline(transaction=False)
        for field, n in fields.items():
            pipe.hincrby(_pending_key(), _encode(field), n)
        pipe.execute()
        return
    with _lock:
        _local.update(fields)


def _take() -> dict[Field, int]:
    """Remove and return everything waiting."""
    client = _redis()
    if client is not None:
        taken = f"{_pending_key()}:flushing:{uuid.uuid4().hex}"
        try:
            client.rename(_pending_key(), taken)
        except Exception as exc:  # redis.ResponseError: no such key, nothing waiting
            if "no such key" in str(exc).lower():
                return {}
            raise
        raw = client.hgetall(taken)
        client.delete(taken)
        return {_decode(f): int(n) for f, n in raw.items()}
    with _lock:
        taken_local = dict(_local)
        _local.clear()
        return taken_local


def pending() -> dict[Field, int]:
    """Counts still waiting for a flush (read only)."""
    client = _redis()
    if client is not None:
        return {_decode(f): int(n) for f, n in client.hgetall(_pending_key()).items()}
    with _lock:
        return dict(_local)


def flush() -> int:
    """Write the buffered counts to ``ApiUsageDaily``; returns how many key-days were written."""
    taken = _take()
    rows: dict[tuple[int, str, str], dict[str, int]] = {}
    for (key_id, org_id, day, metric), n in taken.items():
        rows.setdefault((key_id, org_id, day), dict.fromkeys(METRICS, 0))[metric] += n
    written = 0
    failed: dict[Field, int] = {}
    for (key_id, org_id, day), counts in rows.items():
        try:
            _apply(key_id, org_id, date.fromisoformat(day), counts)
            written += 1
        except IntegrityError:  # the key was deleted in the meantime: drop its counts
            continue
        except Exception:
            for metric, n in counts.items():
                if n:
                    failed[(key_id, org_id, day, metric)] = n
    if failed:
        _push(failed)
    return written


def _apply(key_id: int, org_id: Any, day: date, counts: dict[str, int]) -> None:
    changes = {metric: F(metric) + counts.get(metric, 0) for metric in METRICS}
    rows = ApiUsageDaily.unscoped.filter(api_key_id=key_id, date=day)
    if rows.update(**changes):
        return
    try:
        with transaction.atomic():
            ApiUsageDaily.unscoped.create(
                organization_id=org_id,
                api_key_id=key_id,
                date=day,
                **{metric: counts.get(metric, 0) for metric in METRICS},
            )
    except IntegrityError:  # another request created today's row first (or the key is gone)
        if not rows.update(**changes):
            raise


def clear() -> None:
    """Drop everything waiting (tests)."""
    client = _redis()
    if client is not None:
        client.delete(_pending_key())
    with _lock:
        _local.clear()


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

    def entry_for(key: ApiKey) -> dict[str, Any]:
        return per_key.setdefault(
            key.pk,
            {
                "id": key.pk,
                "name": key.name,
                "prefix": key.prefix,
                "level": key.level,
                "is_active": key.is_active,
                "days": {d: _zero(d) for d in dates},
            },
        )

    def add(key: ApiKey, day: date, counts: dict[str, int]) -> None:
        for bucket in (entry_for(key)["days"][day], total[day]):
            for metric in METRICS:
                bucket[metric] += counts.get(metric, 0)

    for row in rows:
        add(row.api_key, row.date, {m: getattr(row, m) for m in METRICS})
    if settings.API_USAGE_BUFFER:
        waiting: dict[tuple[int, date], dict[str, int]] = {}
        for (key_id, _org, day_text, metric), n in pending().items():
            day = date.fromisoformat(day_text)
            if start <= day <= today:
                waiting.setdefault((key_id, day), {})[metric] = n
        keys_by_id = ApiKey.objects.in_bulk({key_id for key_id, _ in waiting})
        for (key_id, day), counts in waiting.items():
            if key_id in keys_by_id:  # scoped: only the active organization's keys
                add(keys_by_id[key_id], day, counts)

    def totals(points: list[dict[str, Any]]) -> dict[str, int]:
        return {k: sum(p[k] for p in points) for k in METRICS}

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
