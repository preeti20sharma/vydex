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
