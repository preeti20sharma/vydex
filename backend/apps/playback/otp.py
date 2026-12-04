"""OTPs: the short-lived tokens a customer's server mints for one viewer, plus ``playbackInfo``.

* Dynamic OTPs (``POST /v1/videos/{id}/otp``) are 32 random bytes kept in the cache (Redis) with
  their claims until they expire. The first playback session binds the OTP to that viewer's IP
  and browser; the same OTP from anywhere else is refused (``otp_reused``), so a copied embed
  code is useless.
* Static OTPs (Quick embed in the dashboard) are rows in ``QuickEmbed``, valid until they expire
  or are revoked, and can be shared by any number of viewers.

Only SHA-256 hashes of tokens are stored, in both places.

``playbackInfo`` is ``base64url(json) "." base64url(hmac-sha256)`` over ``{"videoId": ...}``: the
player can read the video id without a lookup, and the server checks it was not altered.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import secrets
import time
from datetime import datetime, timedelta
from typing import Any

from django.conf import settings
from django.core.cache import cache
from django.utils import timezone

from apps.playback.models import QuickEmbed

MIN_TTL = 30
MAX_DYNAMIC_TTL = 7 * 24 * 3600
QUICK_EMBED_DEFAULT_DAYS = 7
QUICK_EMBED_MAX_DAYS = 365


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def _unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


# ----------------------------------------------------------------------------- playbackInfo


def _sign(payload: str) -> str:
    key = str(settings.PLAYBACK_INFO_SIGNING_KEY).encode()
    return _b64(hmac.new(key, payload.encode(), hashlib.sha256).digest())


def playback_info(public_id: str, *, live: bool = False) -> str:
    """``{"videoId"}`` for a video; a live stream's adds ``"isLive": true`` (``videoId`` is then
    the stream id), so the player knows before it starts the session."""
    data: dict[str, Any] = {"videoId": public_id}
    if live:
        data["isLive"] = True
    payload = _b64(json.dumps(data, separators=(",", ":")).encode())
    return f"{payload}.{_sign(payload)}"


def read_playback_info(value: str) -> str | None:
    """The video id, or None when the value is malformed or was not signed by us."""
    if not isinstance(value, str) or len(value) > 4096 or value.count(".") != 1:
        return None
    payload, signature = value.split(".")
    if not hmac.compare_digest(signature, _sign(payload)):
        return None
    try:
        data = json.loads(_unb64(payload))
    except (ValueError, UnicodeDecodeError):
        return None
    video_id = data.get("videoId") if isinstance(data, dict) else None
    return video_id if isinstance(video_id, str) else None


# ----------------------------------------------------------------------------- issuing


def issue(claims: dict[str, Any], ttl: int) -> str:
    """Store a dynamic OTP and return its token."""
    ttl = max(MIN_TTL, min(ttl, MAX_DYNAMIC_TTL))
    token = secrets.token_urlsafe(32)
    stored = {**claims, "exp": int(time.time()) + ttl, "static": False}
    cache.set(f"otp:{token_hash(token)}", stored, timeout=ttl)
    return token


def issue_static(claims: dict[str, Any], expires_at: datetime) -> tuple[str, str, dict[str, Any]]:
    """A token for a QuickEmbed row: (token, hash, claims to store). The caller saves the row."""
    token = secrets.token_urlsafe(32)
    stored = {**claims, "exp": int(expires_at.timestamp()), "static": True}
    return token, token_hash(token), stored


# ----------------------------------------------------------------------------- reading


def lookup(token: str) -> dict[str, Any] | None:
    """The OTP's claims while it is valid, else None."""
    if not isinstance(token, str) or not 16 <= len(token) <= 512:
        return None
    digest = token_hash(token)
    claims = cache.get(f"otp:{digest}")
    if isinstance(claims, dict) and claims.get("exp", 0) > time.time():
        return {**claims, "hash": digest}
    embed = (
        QuickEmbed.unscoped.filter(
            token_hash=digest, revoked_at__isnull=True, expires_at__gt=timezone.now()
        )
        .only("pk", "claims", "last_used_at")
        .first()
    )
    if embed is None:
        return None
    now = timezone.now()
    if embed.last_used_at is None or now - embed.last_used_at > timedelta(minutes=5):
        QuickEmbed.unscoped.filter(pk=embed.pk).update(last_used_at=now)
    return {**embed.claims, "hash": digest, "static": True}


def bind(claims: dict[str, Any], ip: str | None, user_agent: str) -> bool:
    """Tie a dynamic OTP to its first viewer. False when another viewer already holds it."""
    if claims.get("static"):
        return True
    viewer = {"ip": ip or "", "ua": hashlib.sha256(user_agent.encode()).hexdigest()[:16]}
    key = f"otp-bind:{claims['hash']}"
    ttl = max(1, int(claims["exp"] - time.time()))
    if cache.add(key, viewer, timeout=ttl):
        return True
    return cache.get(key) == viewer
