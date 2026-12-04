"""Playing a live stream: the same OTP, session and license flow as a video (README "Secure
playback").

* ``POST /v1/live/{id}/otp`` mints an OTP whose claims name the stream (``live``) instead of a
  video. The stream's own rules (domains, IP and country, watermark, player) fill in whatever the
  request and its ``policyId`` leave out, like a policy does.
* ``POST /v1/playback/session`` (``apps.playback.sessions.start``) hands such an OTP to
  ``start_session``: it runs every check a video session runs, then returns the broadcast's HLS
  master playlist through the media proxy (key URIs bound to the session), ``isLive``,
  ``dvrWindow`` and the chat settings with a chat token.
* The license service releases only the broadcast's own key (``kids``) to its sessions, while the
  broadcast's segments are stored and the plan includes live.
"""

from __future__ import annotations

import secrets
import time
from datetime import UTC, datetime
from typing import Any

from django.conf import settings
from django.core.cache import cache

from apps.accounts.models import Organization
from apps.analytics import ingest
from apps.core.exceptions import ServiceError
from apps.license import drm
from apps.license.models import ContentKey
from apps.playback import delivery, otp, policies, watermark
from apps.playback.services import ClaimInput, player_url, viewer_claims
from apps.playback.sessions import Viewer, check_viewer, profile_theme, store

from . import chat, gating, services
from .models import LatencyMode, LiveSession, LiveStatus, LiveStream

PREVIEW_TTL = 10 * 60
ALIVE_CACHE_SECONDS = 30
ENCRYPTION_LABEL = "Encrypted: AES-128 (HLS)"


def _with_stream_rules(stream: LiveStream, given: ClaimInput) -> ClaimInput:
    if given.domains is None:
        given.domains = list(stream.domains or [])
    if given.ip_geo is None:
        given.ip_geo = dict(stream.ip_geo or {})
    if given.watermark is None and given.watermark_template_id in (None, ""):
        if stream.watermark:
            given.watermark = list(stream.watermark)
        elif stream.watermark_template_id:
            given.watermark_template_id = stream.watermark_template_id
    if given.player in (None, "") and stream.player_id:
        given.player = stream.player_id
    return given


def claims_for(org: Organization, stream: LiveStream, given: ClaimInput) -> dict[str, Any]:
    return {
        "org": str(org.pk),
        "live": stream.pk,
        "video": 0,
        "vid": stream.public_id,
        **viewer_claims(org, _with_stream_rules(stream, given)),
    }


def mint_otp(
    org: Organization, stream: LiveStream, given: ClaimInput, ttl: int | None
) -> dict[str, str]:
    gating.require(org)
    merged, ttl = policies.apply(org, given, ttl)
    claims = claims_for(org, stream, merged)
    token = otp.issue(claims, ttl or int(settings.OTP_DEFAULT_TTL))
    return {"otp": token, "playbackInfo": otp.playback_info(stream.public_id, live=True)}


SAMPLE_MESSAGE = (
    "This is a sample stream: it looks live, but no encoder sends it video, so there is nothing "
    "to play. Connect OBS to a stream of your own to watch a real broadcast."
)


def _sample(stream: LiveStream) -> ServiceError:
    """Demo data (``seed_demo``) has health, chat and polls but no broadcast or key."""
    return _refuse("sample_stream", SAMPLE_MESSAGE, 409)


def preview(org: Organization, stream: LiveStream) -> dict[str, str]:
    """A ten-minute OTP for the dashboard's own preview: the stream's watermark, no site rules."""
    gating.require(org)
    if stream.is_sample:
        raise _sample(stream)
    claims = claims_for(org, stream, ClaimInput())
    claims["domains"] = []
    claims["ipGeo"] = {}
    token = otp.issue(claims, PREVIEW_TTL)
    info = otp.playback_info(stream.public_id, live=True)
    return {"otp": token, "playback_info": info, "player_url": player_url(token, info)}


# ----------------------------------------------------------------------------- session


def _refuse(code: str, message: str, status: int = 403) -> ServiceError:
    return ServiceError(code, message, status)


def _not_live(stream: LiveStream) -> ServiceError:
    if stream.status == LiveStatus.SCHEDULED:
        when = stream.scheduled_at.isoformat() if stream.scheduled_at else ""
        return _refuse(
            "stream_scheduled", f"This live stream starts later{f' ({when})' if when else ''}.", 409
        )
    if stream.status == LiveStatus.ENDED:
        return _refuse("stream_ended", "This live stream has ended.", 409)
    return _refuse("stream_not_live", "This live stream hasn't started yet. Try again soon.", 409)


def start_session(*, claims: dict[str, Any], viewer: Viewer, player: Any = None) -> dict[str, Any]:
    stream = (
        LiveStream.unscoped.select_related("organization")
        .filter(pk=claims["live"], organization_id=claims["org"])
        .first()
    )
    if stream is None or stream.public_id != claims.get("vid"):
        raise _refuse("stream_unavailable", "This live stream is no longer available.", 404)
    org_id = str(stream.organization_id)
    access = gating.access(stream.organization)
    if not stream.organization.is_active or not access.allowed:
        raise _refuse("plan_inactive", "This video can't be played right now.", 403)
    if stream.is_sample:
        raise _sample(stream)
    if stream.status != LiveStatus.LIVE:
        raise _not_live(stream)
    broadcast = services.active_session(stream)
    key = (
        ContentKey.unscoped.filter(live_session=broadcast, package="hls").first()
        if broadcast
        else None
    )
    if broadcast is None or key is None or not broadcast.prefix:
        raise _not_live(stream)
    ctx = ingest.viewer_context(viewer, claims, stream.public_id)
    check_viewer(org_id, claims, viewer, ctx)
    limit = access.concurrent_viewers
    if limit and services.viewers(stream) >= limit:
        raise _refuse(
            "viewer_limit", "This live stream is full right now. Try again in a moment.", 403
        )

    token = secrets.token_urlsafe(32)
    ttl = int(settings.PLAYBACK_SESSION_TTL)
    session = {
        "org": org_id,
        "live": stream.pk,
        "liveSession": broadcast.pk,
        "video": 0,
        "vid": stream.public_id,
        "version": 0,
        "prefix": broadcast.prefix,
        "kids": [key.kid],
        "ip": viewer.ip,
        "userId": claims.get("userId") or "",
        "exp": int(time.time()) + ttl,
        **ctx,
        "sid": ingest.session_id(token),
    }
    store(token, session, ttl)
    ingest.session_started(session)
    return _response(stream, broadcast, claims, session, token, viewer, player, access)


def _response(
    stream: LiveStream,
    broadcast: LiveSession,
    claims: dict[str, Any],
    session: dict[str, Any],
    token: str,
    viewer: Viewer,
    player: Any,
    access: gating.LiveAccess,
) -> dict[str, Any]:
    expires_at = datetime.fromtimestamp(session["exp"], tz=UTC)
    sources = delivery.sources(token, broadcast.prefix, {"hls"}, expires_at)
    sources["thumbnails"] = None
    license_base = delivery.license_base()
    layers = watermark.resolve(
        claims.get("watermark") or [],
        {
            "name": claims.get("name"),
            "email": claims.get("email"),
            "userId": claims.get("userId"),
            "ip": viewer.ip,
        },
    )
    top = (broadcast.ladder or [{}])[0]
    dvr_window = stream.dvr_window if stream.dvr_enabled else 0
    return {
        "sessionToken": token,
        "expiresAt": expires_at.isoformat().replace("+00:00", "Z"),
        "video": {
            "id": stream.public_id,
            "title": stream.title,
            "duration": None,
            "width": top.get("width"),
            "height": top.get("height"),
        },
        "sources": sources,
        "license": {
            "clearkey": f"{license_base}/v1/clearkey",
            "keyBase": f"{license_base}/v1/keys/",
        },
        "poster": None,
        "captions": [],
        "chapters": [],
        "watermark": layers,
        "theme": profile_theme(session["org"], claims.get("player") or player or stream.player_id),
        # Live streams stay on AES-128 HLS (a fresh key per broadcast); no DRM systems.
        "drm": drm.none_block(),
        "encryption": ENCRYPTION_LABEL,
        "isLive": True,
        "live": {
            "streamId": stream.public_id,
            "status": stream.status,
            "startedAt": broadcast.started_at.isoformat().replace("+00:00", "Z"),
            "latencyMode": stream.latency_mode or LatencyMode.NORMAL,
            "segmentSeconds": broadcast.segment_seconds,
            "dvr": {"enabled": stream.dvr_enabled, "window": dvr_window},
        },
        "dvrWindow": dvr_window,
        "chat": chat.session_chat(stream, claims, session, access),
    }


# ----------------------------------------------------------------------------- license checks


def broadcast_alive(live_session_pk: Any) -> bool:
    """The broadcast still exists and its segments are stored (cached briefly: the license
    service asks on every key request)."""
    key = f"live-alive:{live_session_pk}"
    cached = cache.get(key)
    if cached is not None:
        return bool(cached)
    ok = LiveSession.unscoped.filter(pk=live_session_pk, segments_deleted_at=None).exists()
    cache.set(key, ok, timeout=ALIVE_CACHE_SECONDS)
    return ok


def live_plan_ok(org_id: Any) -> bool:
    return gating.allowed(org_id)
