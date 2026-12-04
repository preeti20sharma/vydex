"""The event buffer between ingest and the event store.

Heartbeats arrive one at a time; ClickHouse wants inserts of thousands of rows. Rows are pushed
onto a Redis list (``RPUSH``) and the flush task takes them off in batches (``LRANGE`` + ``LTRIM``
in one ``MULTI``, so two flushers never take the same rows). Without Redis (single-process
development) an in-process list stands in, which only that process can flush.
"""

from __future__ import annotations

import json
import threading
from collections import deque
from typing import Any

from django.core.cache import cache

KINDS = ("playback", "security")

_lock = threading.Lock()
_local: dict[str, deque[dict[str, Any]]] = {kind: deque() for kind in KINDS}


def _redis() -> Any | None:
    try:
        from django_redis.cache import RedisCache
    except ImportError:  # pragma: no cover
        return None
    backend = getattr(cache, "_wrapped", cache)
    if not isinstance(cache, RedisCache) and not isinstance(backend, RedisCache):
        return None
    from django_redis import get_redis_connection

    return get_redis_connection("default")


def _key(kind: str) -> str:
    if kind not in KINDS:
        raise ValueError(f"Unknown buffer {kind!r}")
    return cache.make_key(f"analytics:buffer:{kind}")


def push(kind: str, rows: list[dict[str, Any]]) -> int:
    """Append rows; returns how many rows of this kind are now waiting."""
    if not rows:
        return size(kind)
    client = _redis()
    if client is not None:
        return int(client.rpush(_key(kind), *[json.dumps(r) for r in rows]))
    with _lock:
        _local[kind].extend(rows)
        return len(_local[kind])


def drain(kind: str, limit: int) -> list[dict[str, Any]]:
    """Take up to ``limit`` of the oldest rows off the buffer."""
    client = _redis()
    if client is not None:
        key = _key(kind)
        pipe = client.pipeline(transaction=True)
        pipe.lrange(key, 0, limit - 1)
        pipe.ltrim(key, limit, -1)
        raw, _ = pipe.execute()
        return [json.loads(item) for item in raw]
    with _lock:
        queue = _local[kind]
        return [queue.popleft() for _ in range(min(limit, len(queue)))]


def requeue(kind: str, rows: list[dict[str, Any]]) -> None:
    """Put rows back at the front, oldest first (after a failed insert)."""
    if not rows:
        return
    client = _redis()
    if client is not None:
        client.lpush(_key(kind), *[json.dumps(r) for r in reversed(rows)])
        return
    with _lock:
        _local[kind].extendleft(reversed(rows))


def size(kind: str) -> int:
    client = _redis()
    if client is not None:
        return int(client.llen(_key(kind)))
    with _lock:
        return len(_local[kind])


def clear() -> None:
    """Drop everything waiting (tests)."""
    client = _redis()
    for kind in KINDS:
        if client is not None:
            client.delete(_key(kind))
        with _lock:
            _local[kind].clear()
