"""Which playback sessions of a userId are live right now, from session starts and heartbeats.

A session is live while it has started or sent a heartbeat in the last ``LIVE_SECONDS`` (three
missed 10-second heartbeats). Each entry also carries a device key (browser fingerprint and IP),
so a viewer who reloads the page replaces their own session instead of counting twice.

The map lives in the cache under one key per organization and userId. Concurrent updates can
lose a touch, which at worst undercounts for one heartbeat; that is acceptable for this check.
"""

from __future__ import annotations

import hashlib
import time
from typing import Any

from django.core.cache import cache

LIVE_SECONDS = 35
KEEP_SECONDS = 300


def _key(org_id: str, user_id: str) -> str:
    return f"live:{org_id}:{hashlib.sha256(user_id.encode()).hexdigest()[:24]}"


def device_key(fingerprint: str, ip: str | None) -> str:
    return hashlib.sha256(f"{fingerprint}|{ip or ''}".encode()).hexdigest()[:16]


def _fresh(entries: Any, now: float) -> dict[str, dict[str, Any]]:
    if not isinstance(entries, dict):
        return {}
    return {
        sid: e
        for sid, e in entries.items()
        if isinstance(e, dict) and now - float(e.get("ts", 0)) < LIVE_SECONDS
    }


def live(org_id: str, user_id: str, now: float | None = None) -> dict[str, dict[str, Any]]:
    """``{session_id: {"ts", "dev"}}`` of the live sessions."""
    if not user_id:
        return {}
    return _fresh(cache.get(_key(org_id, user_id)), now or time.time())


def touch(org_id: str, user_id: str, session_id: str, device: str, now: float | None = None) -> int:
    """Mark a session live; returns how many distinct devices are live for the userId."""
    if not user_id:
        return 0
    moment = now or time.time()
    key = _key(org_id, user_id)
    entries = _fresh(cache.get(key), moment)
    entries[session_id] = {"ts": moment, "dev": device}
    cache.set(key, entries, timeout=KEEP_SECONDS)
    return len({e["dev"] for e in entries.values()})


def remove(org_id: str, user_id: str, session_id: str) -> None:
    if not user_id:
        return
    key = _key(org_id, user_id)
    entries = _fresh(cache.get(key), time.time())
    if entries.pop(session_id, None) is not None:
        cache.set(key, entries, timeout=KEEP_SECONDS)


def other_devices(org_id: str, user_id: str, device: str, now: float | None = None) -> int:
    """Other devices with a live session of the userId. Sessions on this device (a reload, a
    second player on the page) are not counted."""
    return len(
        {e.get("dev") for e in live(org_id, user_id, now).values() if e.get("dev") != device}
    )


# ----------------------------------------------------------------------------- live streams
# Concurrent viewers of a live stream, from session starts and heartbeats. Each viewer is counted
# once per 15-second bucket (``cache.add`` then ``incr``, both atomic in Redis), and a player sends
# a heartbeat every 10 seconds, so every live viewer lands in every bucket. The count is the larger
# of the current and the previous bucket; a viewer who leaves drops out within 30 seconds.

STREAM_BUCKET_SECONDS = 15


def _bucket(now: float) -> int:
    return int(now // STREAM_BUCKET_SECONDS)


def stream_seen(stream: Any, session_id: str, now: float | None = None) -> None:
    """Count a live-stream playback session as watching now."""
    if not session_id:
        return
    bucket = _bucket(now or time.time())
    ttl = STREAM_BUCKET_SECONDS * 3
    if cache.add(f"lvs:{stream}:{bucket}:{session_id}", 1, ttl):
        counter = f"lvc:{stream}:{bucket}"
        cache.add(counter, 0, ttl)
        try:
            cache.incr(counter)
        except ValueError:  # expired between add and incr
            cache.set(counter, 1, ttl)


def stream_viewers(stream: Any, now: float | None = None) -> int:
    bucket = _bucket(now or time.time())
    counts = cache.get_many([f"lvc:{stream}:{bucket}", f"lvc:{stream}:{bucket - 1}"])
    return max([int(v or 0) for v in counts.values()] or [0])
