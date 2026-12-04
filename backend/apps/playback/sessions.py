"""Playback sessions: the player trades an OTP for one.

``start`` runs every check the brief lists, in order: the OTP is valid and matches
``playbackInfo``, the video is ready, the organization's plan is in force, the viewer's userId
or IP is not blocked, the embedding site, IP and country pass the OTP's rules and then the
account-wide ones (``apps.analytics.security``), a dynamic OTP is not being reused by a second
viewer, and the userId is under the account's concurrent-session limit. It then stores the
session in the cache and builds everything the player needs.

Refusals after the OTP is identified are recorded as security events, and the piracy-relevant
ones as findings (``apps.analytics.piracy``); a started session is recorded as a ``session``
event, and its heartbeats keep it live for the concurrent-session checks.

A session token is 32 random bytes, kept only as a SHA-256 hash. The license service and the media
proxy accept it until it expires (``PLAYBACK_SESSION_TTL``).

**DRM.** A video packaged with a DRM provider's keys gets a ``drm`` block listing the systems the
session may use (``apps.license.drm``) and their license URLs, and the ``encryption`` label
"DRM (Widevine, PlayReady, FairPlay)"; other videos say "Encrypted". A DRM-packaged video with no
usable provider is refused with ``503 drm_unavailable``: it has no Encrypted-tier package.
"""

from __future__ import annotations

import hashlib
import secrets
import time
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

from django.conf import settings
from django.core.cache import cache

from apps.accounts.models import Organization
from apps.analytics import ingest, piracy, security
from apps.billing import metering
from apps.billing.services import current_subscription
from apps.core.exceptions import ServiceError
from apps.license import drm
from apps.license.models import ContentKey
from apps.license.providers import DRM_WRAPPING
from apps.videos import storage
from apps.videos.models import Chapter, FileKind, MediaFile, Subtitle, Video, VideoStatus

from . import delivery, otp, rules, theme, watermark
from .models import PlayerProfile

ENCRYPTION_LABEL = drm.ENCRYPTED_LABEL
PLAN_CACHE_SECONDS = 60


@dataclass(frozen=True)
class Viewer:
    ip: str | None
    user_agent: str
    country: str | None
    ancestor_origins: list[str]
    referrer: str
    accept_language: str = ""


def _key(token: str) -> str:
    return f"ps:{hashlib.sha256(token.encode()).hexdigest()}"


def revoke(token: str) -> None:
    """End a session at once (a viewer was blocked mid-playback)."""
    cache.delete(_key(token))


def lookup(token: str) -> dict[str, Any] | None:
    """The live session for a token, else None."""
    if not isinstance(token, str) or not 20 <= len(token) <= 100:
        return None
    data = cache.get(_key(token))
    if isinstance(data, dict) and data.get("exp", 0) > time.time():
        return data
    return None


def plan_in_force(org_id: str) -> bool:
    """Cached for a minute: the license service asks on every key request."""
    key = f"plan-ok:{org_id}"
    cached = cache.get(key)
    if cached is not None:
        return bool(cached)
    org = Organization.objects.filter(pk=org_id, is_active=True).first()
    subscription = current_subscription(org) if org else None
    ok = bool(subscription and subscription.is_current)
    cache.set(key, ok, timeout=PLAN_CACHE_SECONDS)
    return ok


def video_alive(video_pk: int, version: int) -> bool:
    key = f"video-ok:{video_pk}:{version}"
    cached = cache.get(key)
    if cached is not None:
        return bool(cached)
    ok = Video.unscoped.filter(
        pk=video_pk, version=version, deleted_at=None, status=VideoStatus.READY
    ).exists()
    cache.set(key, ok, timeout=PLAN_CACHE_SECONDS)
    return ok


def _refuse(code: str, message: str, status: int = 403) -> ServiceError:
    return ServiceError(code, message, status)


def _profile(org_id: str, wanted: Any) -> dict[str, Any]:
    profiles = PlayerProfile.unscoped.filter(organization_id=org_id)
    chosen = None
    if wanted not in (None, ""):
        try:
            chosen = profiles.filter(pk=int(wanted)).first()
        except (TypeError, ValueError):
            chosen = None
    if chosen is None:
        chosen = profiles.filter(is_default=True).first()
    return theme.normalize(chosen.options if chosen else {})


def start(
    *, otp_token: str, playback_info: str, viewer: Viewer, player: Any = None
) -> dict[str, Any]:
    claims = otp.lookup(otp_token)
    if claims is None:
        raise _refuse(
            "otp_invalid", "This video link has expired. Reload the page to try again.", 401
        )
    video_id = otp.read_playback_info(playback_info)
    if video_id is None or video_id != claims.get("vid"):
        raise _refuse("playback_info_invalid", "The embed code is incomplete or was changed.", 400)
    if claims.get("live"):
        from apps.live.playback import start_session

        return start_session(claims=claims, viewer=viewer, player=player)

    video = (
        Video.unscoped.select_related("poster")
        .filter(pk=claims["video"], organization_id=claims["org"], deleted_at=None)
        .first()
    )
    if video is None or video.public_id != video_id:
        raise _refuse("video_unavailable", "This video is no longer available.", 404)
    if video.status != VideoStatus.READY:
        raise _refuse("video_not_ready", "This video is still being prepared.", 409)
    org_id = str(video.organization_id)
    if not plan_in_force(org_id):
        raise _refuse("plan_inactive", "This video can't be played right now.", 403)
    if not metering.bandwidth_allowed(org_id):
        # Past the month's bandwidth plus the grace in plans.json (usagePolicy). Sessions that
        # already started keep playing; only new ones wait for a top-up or the next month.
        raise _refuse("bandwidth_exhausted", "This video can't be played right now.", 403)

    ctx = ingest.viewer_context(viewer, claims, video.public_id)
    check_viewer(org_id, claims, viewer, ctx)

    rows = list(
        ContentKey.unscoped.filter(video=video, version=video.version).only(
            "package", "kid", "wrapping", "version", "video_id"
        )
    )
    if not rows:
        raise _refuse("video_unavailable", "This video is no longer available.", 404)
    session_drm = drm.for_video(org_id, video, rows)
    if session_drm.packaged and not session_drm.systems:
        raise _refuse("drm_unavailable", "This video can't be played right now.", 503)
    # Keys the Encrypted-tier endpoints may release: never the DRM provider's.
    clear_kids = sorted(r.kid for r in rows if r.wrapping != DRM_WRAPPING)
    packages = {r.package for r in rows}

    token = secrets.token_urlsafe(32)
    ttl = int(settings.PLAYBACK_SESSION_TTL)
    exp = int(time.time()) + ttl
    prefix = storage.video_prefix(video)
    session = {
        "org": org_id,
        "video": video.pk,
        "vid": video.public_id,
        "version": video.version,
        "prefix": prefix,
        "kids": clear_kids,
        "drm": {
            "systems": session_drm.systems,
            "contentIds": session_drm.content_ids,
            "kids": session_drm.kids,
        },
        "offline": claims.get("offline") or {"allowed": False},
        "ip": viewer.ip,
        "userId": claims.get("userId") or "",
        "exp": exp,
        **ctx,
        "sid": ingest.session_id(token),
    }
    cache.set(_key(token), session, timeout=ttl)
    ingest.session_started(session)
    return _response(video, claims, session, token, viewer, player, packages, session_drm)


def store(token: str, session: dict[str, Any], ttl: int) -> None:
    cache.set(_key(token), session, timeout=ttl)


def check_viewer(org_id: str, claims: dict[str, Any], viewer: Viewer, ctx: dict[str, Any]) -> None:
    """The per-viewer checks every session start runs, video or live: blocks, the site, IP and
    country rules (the OTP's, then the account's), OTP reuse and the concurrent-session limit.
    Refusals are recorded as security events and, when they are piracy evidence, findings."""

    def refuse(code: str, message: str) -> ServiceError:
        piracy.record_refusal(org_id, code, ctx)
        return _refuse(code, message)

    if piracy.blocked_entity(org_id, ctx["userId"], viewer.ip) is not None:
        raise refuse("blocked", "Playback is blocked for this viewer. Contact the site owner.")
    host = rules.embedding_host(viewer.ancestor_origins, viewer.referrer)
    account = security.config_for(org_id)
    refusal = rules.check(
        domains=security.domains_for(account, claims.get("domains") or []),
        ip_geo=claims.get("ipGeo") or {},
        host=host,
        ip=viewer.ip,
        country=viewer.country,
    ) or security.check(account, host=host, ip=viewer.ip, country=viewer.country)
    if refusal:
        raise refuse(refusal.code, refusal.message)
    if not otp.bind(claims, viewer.ip, viewer.user_agent):
        raise refuse("otp_reused", "This video link was opened somewhere else. Reload the page.")
    if piracy.concurrent_refusal(org_id, ctx):
        raise refuse(
            "concurrent_limit",
            "This account is already watching on the maximum number of devices. "
            "Close another player and try again.",
        )


def profile_theme(org_id: str, wanted: Any) -> dict[str, Any]:
    return _profile(org_id, wanted)


def _response(
    video: Video,
    claims: dict[str, Any],
    session: dict[str, Any],
    token: str,
    viewer: Viewer,
    player: Any,
    packages: set[str],
    session_drm: drm.SessionDrm,
) -> dict[str, Any]:
    expires_at = datetime.fromtimestamp(session["exp"], tz=UTC)
    prefix = session["prefix"]
    base = delivery.api_base()
    license_base = delivery.license_base()

    sources = delivery.sources(token, prefix, packages, expires_at)
    has_sprites = MediaFile.unscoped.filter(
        video=video, version=video.version, kind=FileKind.SPRITE_VTT
    ).exists()
    if not has_sprites:
        sources["thumbnails"] = None

    poster = None
    if video.poster is not None:
        poster = delivery.poster_url(
            video.poster.key, prefix, token, int(settings.PLAYBACK_SESSION_TTL)
        )

    captions = [
        {
            "id": s.pk,
            "language": s.language,
            "label": s.label,
            "default": s.is_default,
            "url": f"{base}/v1/playback/captions/{token}/{s.pk}.vtt",
        }
        for s in Subtitle.unscoped.filter(
            video=video, enabled=True, status=Subtitle.Status.READY
        ).order_by("-is_default", "label")
    ]
    chapters = [
        {"start": c.start, "title": c.title}
        for c in Chapter.unscoped.filter(video=video).order_by("start")
    ]
    layers = watermark.resolve(
        claims.get("watermark") or [],
        {
            "name": claims.get("name"),
            "email": claims.get("email"),
            "userId": claims.get("userId"),
            "ip": viewer.ip,
        },
    )
    return {
        "sessionToken": token,
        "expiresAt": expires_at.isoformat().replace("+00:00", "Z"),
        "video": {
            "id": video.public_id,
            "title": video.title,
            "duration": video.duration,
            "width": video.width,
            "height": video.height,
        },
        "sources": sources,
        "license": {
            "clearkey": f"{license_base}/v1/clearkey",
            "keyBase": f"{license_base}/v1/keys/",
        },
        "poster": poster,
        "captions": captions,
        "chapters": chapters,
        "watermark": layers,
        "theme": _profile(session["org"], claims.get("player") or player),
        "drm": drm.response_block(session_drm, session["offline"], license_base),
        "encryption": drm.label(session_drm.systems),
        "isLive": False,
        "live": None,
        "dvrWindow": None,
        "chat": None,
    }
