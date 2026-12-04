"""Analytics ingest: player heartbeats and server-side playback events.

**Player heartbeats** (``POST /v1/playback/heartbeat``, see ``apps.analytics.views``) carry the
session token, so every event is tied to the session's organization, video and viewer; the
body cannot name another organization or video. Each session has its own token bucket
(``API_RATE_LIMITS["heartbeat"]``).

**Server events** are recorded where they happen: session started or refused
(``apps.playback.sessions``), the first key released to a session or a refused license request
(``apps.license.views``), and the first manifest served to a session (the media proxy).

**Buffering.** With ``ANALYTICS_BUFFER`` on (Docker, production) rows go to a Redis list
(``apps.analytics.buffer``) and ``workers.analytics.flush_events`` (Celery Beat, every
``ANALYTICS_FLUSH_SECONDS``) writes them to the event store in batches; a buffer that reaches
``ANALYTICS_FLUSH_SIZE`` rows queues a flush at once. With it off (local development, tests)
rows are written straight away.

**Bandwidth.** Each heartbeat's ``bytes_estimate`` is the rendition bitrate times the seconds
watched since the previous one. Flushing adds them up per organization and UTC day in
``BandwidthDaily``; ``bandwidth_bytes(org, day)`` reads it back for plan metering (Phase 9).
"""

from __future__ import annotations

import hashlib
import time
from collections import defaultdict
from datetime import date
from typing import TYPE_CHECKING, Any
from urllib.parse import urlsplit

import structlog
from django.conf import settings
from django.core.cache import cache
from django.db import IntegrityError, transaction
from django.db.models import F
from django.utils import timezone

from . import buffer, liveness, useragent
from .models import BandwidthDaily
from .store import PlaybackRow, SecurityRow, get_store

if TYPE_CHECKING:
    from apps.accounts.models import Organization
    from apps.playback.sessions import Viewer

log = structlog.get_logger(__name__)

MAX_WATCHED_SECONDS = 30.0  # per heartbeat, whatever the client claims
FLUSH_QUEUED_KEY = "analytics:flush-queued"


# ============================================================================= writing


def write(
    playback: list[PlaybackRow] | None = None, security: list[SecurityRow] | None = None
) -> None:
    """Queue rows for the event store, or write them now when buffering is off."""
    playback = playback or []
    security = security or []
    if not playback and not security:
        return
    if not settings.ANALYTICS_BUFFER:
        persist(playback, security)
        return
    waiting = 0
    if playback:
        waiting = max(waiting, buffer.push("playback", [r.to_json() for r in playback]))
    if security:
        waiting = max(waiting, buffer.push("security", [r.to_json() for r in security]))
    if waiting >= int(settings.ANALYTICS_FLUSH_SIZE) and cache.add(FLUSH_QUEUED_KEY, 1, 5):
        from workers.analytics import flush_events

        flush_events.delay()


def persist(playback: list[PlaybackRow], security: list[SecurityRow]) -> None:
    store = get_store()
    if playback:
        store.insert_playback(playback)
        add_bandwidth(playback)
    if security:
        store.insert_security(security)


def add_bandwidth(rows: list[PlaybackRow]) -> None:
    totals: dict[tuple[str, date], int] = defaultdict(int)
    for row in rows:
        if row.bytes_estimate:
            totals[(row.org_id, row.ts.date())] += int(row.bytes_estimate)
    for (org_id, day), amount in totals.items():
        existing = BandwidthDaily.unscoped.filter(organization_id=org_id, day=day)
        if existing.update(bytes=F("bytes") + amount, updated_at=timezone.now()):
            continue
        try:
            with transaction.atomic():
                BandwidthDaily.unscoped.create(organization_id=org_id, day=day, bytes=amount)
        except IntegrityError:  # another flush created the day first
            existing.update(bytes=F("bytes") + amount)


def flush(batch: int | None = None, rounds: int = 20) -> int:
    """Move buffered rows into the store; returns how many rows were written. On a failed insert
    the rows go back to the front of the buffer and the error is raised (the task retries)."""
    size = int(batch or settings.ANALYTICS_FLUSH_BATCH)
    written = 0
    for _ in range(rounds):
        raw_playback = buffer.drain("playback", size)
        raw_security = buffer.drain("security", size)
        if not raw_playback and not raw_security:
            break
        try:
            persist(
                [PlaybackRow.from_json(r) for r in raw_playback],
                [SecurityRow.from_json(r) for r in raw_security],
            )
        except Exception:
            buffer.requeue("playback", raw_playback)
            buffer.requeue("security", raw_security)
            raise
        written += len(raw_playback) + len(raw_security)
        if len(raw_playback) < size and len(raw_security) < size:
            break
    if written:
        log.info("analytics.flushed", rows=written)
    return written


def bandwidth_bytes(org: Organization | str, day: date) -> int:
    """Estimated bytes delivered to an organization's viewers on one UTC day.

    Phase 9 meters bandwidth plans from this. It is an estimate (bitrate x seconds watched,
    reported by the player), counted when buffered events are flushed, so the current day keeps
    growing for a few seconds after playback."""
    org_id = str(getattr(org, "pk", org))
    row = BandwidthDaily.unscoped.filter(organization_id=org_id, day=day).first()
    return int(row.bytes) if row else 0


# ============================================================================= session context


def fingerprint(user_agent: str, accept_language: str = "") -> str:
    """A coarse device fingerprint: the browser's user agent and languages. Two people on the same
    browser build look alike, so it is evidence, never proof."""
    return hashlib.sha256(f"{user_agent}|{accept_language}".encode()).hexdigest()[:16]


def referrer_domain(viewer: Viewer) -> str:
    for candidate in [*viewer.ancestor_origins[:1], viewer.referrer]:
        if candidate:
            host = (urlsplit(str(candidate)).hostname or "").lower()
            if host:
                return host[:255]
    return ""


def viewer_context(viewer: Viewer, claims: dict[str, Any], video_public_id: str) -> dict[str, Any]:
    """What every event of a session repeats: who, where, on what. Stored in the session."""
    client = useragent.parse(viewer.user_agent)
    fp = fingerprint(viewer.user_agent, getattr(viewer, "accept_language", ""))
    return {
        "userId": str(claims.get("userId") or ""),
        "ip": viewer.ip or "",
        "country": viewer.country or "",
        "ua": viewer.user_agent[:500],
        "device": client.device,
        "browser": client.browser,
        "os": client.os,
        "fp": fp,
        "dev": liveness.device_key(fp, viewer.ip),
        "ref": referrer_domain(viewer),
        "vid": video_public_id,
    }


def session_id(token: str) -> str:
    """The id analytics uses for a session: not the token, which stays secret."""
    return hashlib.sha256(token.encode()).hexdigest()[:24]


def _playback_row(session: dict[str, Any], event: str, **values: Any) -> PlaybackRow:
    return PlaybackRow(
        org_id=session["org"],
        video_id=session.get("vid", ""),
        session_id=session.get("sid", ""),
        event=event,
        ts=values.pop("ts", None) or timezone.now(),
        user_id=session.get("userId", ""),
        ip=session.get("ip") or "",
        country=session.get("country", ""),
        device=session.get("device", ""),
        browser=session.get("browser", ""),
        os=session.get("os", ""),
        device_fingerprint=session.get("fp", ""),
        referrer_domain=session.get("ref", ""),
        **values,
    )


def security_row(
    org_id: str, ctx: dict[str, Any], reason: str, *, blocked: bool, detail: str = "", **extra: Any
) -> SecurityRow:
    return SecurityRow(
        org_id=org_id,
        reason=reason,
        ts=extra.pop("ts", None) or timezone.now(),
        user_id=ctx.get("userId", ""),
        session_id=ctx.get("sid", ""),
        video_id=ctx.get("vid", ""),
        ip=ctx.get("ip") or "",
        country=ctx.get("country", ""),
        device_fingerprint=ctx.get("fp", ""),
        user_agent=ctx.get("ua", "")[:500],
        detail=detail[:200],
        blocked=blocked,
        **extra,
    )


# ============================================================================= server events


def session_started(session: dict[str, Any]) -> None:
    write([_playback_row(session, "session")])
    liveness.touch(session["org"], session.get("userId", ""), session["sid"], session["dev"])
    if session.get("live"):
        liveness.stream_seen(session["live"], session["sid"])


def session_refused(org_id: str, ctx: dict[str, Any], reason: str, severity: int = 0) -> None:
    write(security=[security_row(org_id, ctx, reason, blocked=True, severity=severity)])


def _first(session: dict[str, Any], what: str) -> bool:
    """True the first time ``what`` happens in a session (one event per session, not per
    request)."""
    ttl = max(60, int(session.get("exp", 0) - time.time()))
    return bool(cache.add(f"an-{what}:{session.get('sid', '')}", 1, ttl))


def license_issued(session: dict[str, Any]) -> None:
    if session.get("sid") and _first(session, "license"):
        write([_playback_row(session, "license")])


def license_refused(session: dict[str, Any], code: str) -> None:
    """A refused key request for a live session (wrong key, malformed request)."""
    if session.get("sid"):
        write(
            security=[
                security_row(session["org"], session, "license_refused", blocked=True, detail=code)
            ]
        )


def manifest_fetched(session: dict[str, Any]) -> None:
    if session.get("sid") and _first(session, "manifest"):
        write([_playback_row(session, "manifest")])


# ============================================================================= heartbeats


def _watched_ms(session: dict[str, Any], claimed: float, now: float) -> int:
    """Seconds watched since the last heartbeat, as claimed, but never more than the wall-clock
    time since the last one (plus slack) or ``MAX_WATCHED_SECONDS``."""
    key = f"hb-last:{session['sid']}"
    last = cache.get(key)
    cache.set(key, now, timeout=300)
    ceiling = MAX_WATCHED_SECONDS / 2 if last is None else min(MAX_WATCHED_SECONDS, now - last + 2)
    return int(max(0.0, min(float(claimed or 0), ceiling)) * 1000)


def heartbeat(session: dict[str, Any], data: dict[str, Any]) -> PlaybackRow:
    """Record one validated heartbeat (see ``HeartbeatSerializer``) for a live session."""
    now = time.time()
    event = data["event"]
    rendition = data.get("rendition") or {}
    bitrate = int(rendition.get("bitrate") or 0)
    watched_ms = _watched_ms(session, data.get("watchedSeconds") or 0, now)
    error = data.get("error") or {}
    row = _playback_row(
        session,
        event,
        position=float(data.get("position") or 0),
        watched_ms=watched_ms,
        rendition_height=int(rendition.get("height") or 0),
        bitrate=bitrate,
        buffer_ms=int(float(data.get("bufferSeconds") or 0) * 1000),
        dropped_frames=int(data.get("droppedFrames") or 0),
        error_code=str(error.get("code") or "")[:64] if event == "error" else "",
        bytes_estimate=bitrate * watched_ms // 8000,
    )
    write([row])
    user_id = session.get("userId", "")
    if event == "ended":
        liveness.remove(session["org"], user_id, session["sid"])
    else:
        liveness.touch(session["org"], user_id, session["sid"], session.get("dev", ""), now)
        if session.get("live"):  # a live-stream session: count it for the viewer counter
            liveness.stream_seen(session["live"], session["sid"], now)
    return row
