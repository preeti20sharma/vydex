"""License endpoints, called by the player with a playback session token.

``GET  /v1/keys/{kid}``  HLS AES-128: the 16 raw key bytes.
``POST /v1/clearkey``    DASH ClearKey: the W3C license request JSON ``{"kids": [...]}``; answers
                         ``{"keys": [{"kty": "oct", "kid", "k"}], "type": "temporary"}``.
``POST /v1/widevine``, ``/v1/playready``, ``/v1/fairplay``
                         DRM: the CDM's license challenge as the raw body (``?offline=1`` asks
                         for a persistent license). After the same session checks, the challenge
                         goes to the DRM provider (``provider.license_proxy``) and its license
                         comes back as is. ``503 drm_unavailable`` without a provider.
``GET  /v1/fairplay/certificate``
                         The account's Apple FairPlay certificate (DER), for the player.

The token arrives as ``Authorization: Bearer <token>`` or ``?session=<token>`` (Safari's native
HLS cannot add headers). A key is released only when the session is live, the key belongs to the
session's video version, the video is still ready and not deleted, and the plan is in force.
Keys a DRM provider holds are never released by the ClearKey or HLS-key endpoints.
"""

from __future__ import annotations

import base64
import json
import re
from typing import Any

from django.http import HttpRequest, HttpResponse, JsonResponse
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_GET, require_POST

from apps.analytics import ingest
from apps.core.exceptions import ServiceError
from apps.playback import sessions

from . import drm
from .providers import (
    DRM_SYSTEMS,
    FAIRPLAY,
    LicenseError,
    LicenseRequest,
    ProviderNotConfigured,
    drm_provider,
)
from .providers import (
    clearkey as clearkey_store,
)

_KID = re.compile(r"^[0-9a-f]{32}$")
NO_STORE = {"Cache-Control": "no-store", "Pragma": "no-cache"}


def _error(code: str, message: str, status: int) -> JsonResponse:
    return JsonResponse({"code": code, "message": message}, status=status, headers=NO_STORE)


def _token(request: HttpRequest) -> str:
    header = request.headers.get("Authorization", "")
    if header.lower().startswith("bearer "):
        return header[7:].strip()
    return request.GET.get("session", "")


def _session(request: HttpRequest) -> tuple[dict[str, Any] | None, JsonResponse | None]:
    session = sessions.lookup(_token(request))
    if session is None:
        return None, _error("session_invalid", "The playback session has expired.", 401)
    if session.get("live"):
        # A live stream's session: keys of that broadcast only (``kids``), while its segments
        # are still stored and the organization still has live in its plan.
        from apps.live import playback as live_playback

        if not live_playback.broadcast_alive(session["liveSession"]):
            return None, _error(
                "stream_unavailable", "This live stream is no longer available.", 404
            )
        if not live_playback.live_plan_ok(session["org"]):
            return None, _error("plan_inactive", "This video can't be played right now.", 403)
        return session, None
    if not sessions.video_alive(session["video"], session["version"]):
        return None, _error("video_unavailable", "This video is no longer available.", 404)
    if not sessions.plan_in_force(session["org"]):
        return None, _error("plan_inactive", "This video can't be played right now.", 403)
    return session, None


def _keys(kids: list[str]) -> dict[str, bytes]:
    return clearkey_store().keys(kids)


@require_GET
def hls_key(request: HttpRequest, kid: str) -> HttpResponse:
    kid = kid.lower()
    if not _KID.match(kid):
        return _error("key_not_found", "Unknown key.", 404)
    session, error = _session(request)
    if error:
        return error
    assert session is not None  # noqa: S101
    if kid not in session["kids"]:
        ingest.license_refused(session, "key_not_allowed")
        return _error("key_not_allowed", "This key is not part of the session's video.", 403)
    found = _keys([kid])
    if kid not in found:
        ingest.license_refused(session, "key_not_found")
        return _error("key_not_found", "Unknown key.", 404)
    ingest.license_issued(session)
    return HttpResponse(found[kid], content_type="application/octet-stream", headers=NO_STORE)


def _b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def _kid_hex(value: Any) -> str | None:
    if not isinstance(value, str) or len(value) > 64:
        return None
    try:
        raw = base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))
    except (ValueError, TypeError):
        return None
    return raw.hex() if len(raw) == 16 else None


@csrf_exempt
@require_POST
def clearkey(request: HttpRequest) -> HttpResponse:
    session, error = _session(request)
    if error:
        return error
    assert session is not None  # noqa: S101
    try:
        body = json.loads(request.body or b"{}")
    except (ValueError, UnicodeDecodeError):
        ingest.license_refused(session, "invalid_request")
        return _error("invalid_request", "Send a ClearKey license request.", 400)
    raw_kids = body.get("kids") if isinstance(body, dict) else None
    if not isinstance(raw_kids, list) or not 1 <= len(raw_kids) <= 16:
        ingest.license_refused(session, "invalid_request")
        return _error("invalid_request", "Send a ClearKey license request.", 400)
    kids = [k for k in (_kid_hex(v) for v in raw_kids) if k]
    allowed = [k for k in kids if k in session["kids"]]
    if not allowed:
        ingest.license_refused(session, "key_not_allowed")
        return _error("key_not_allowed", "These keys are not part of the session's video.", 403)
    found = _keys(allowed)
    keys = [
        {"kty": "oct", "kid": _b64url(bytes.fromhex(kid)), "k": _b64url(key)}
        for kid, key in found.items()
    ]
    ingest.license_issued(session)
    return JsonResponse({"keys": keys, "type": "temporary"}, headers=NO_STORE)


# ----------------------------------------------------------------------------- DRM


def _drm_session(
    request: HttpRequest, system: str
) -> tuple[dict[str, Any] | None, JsonResponse | None]:
    """The session checks every DRM endpoint runs, then the system's own: a provider is
    configured, the plan allows it and the session's video is packaged for it."""
    session, error = _session(request)
    if error:
        return None, error
    assert session is not None  # noqa: S101
    if drm_provider() is None:
        return None, _error("drm_unavailable", "DRM playback is not configured.", 503)
    if system == FAIRPLAY and not session.get("live") and not drm.fairplay_allowed(session["org"]):
        ingest.license_refused(session, "plan_feature_unavailable")
        return None, _error(
            "plan_feature_unavailable", "This plan doesn't include FairPlay playback.", 402
        )
    if system not in (session.get("drm") or {}).get("systems", []):
        ingest.license_refused(session, "drm_not_enabled")
        return None, _error(
            "drm_not_enabled", "This video is not packaged for this DRM system.", 403
        )
    return session, None


def _license(request: HttpRequest, system: str) -> HttpResponse:
    session, error = _drm_session(request, system)
    if error:
        return error
    assert session is not None  # noqa: S101
    provider = drm_provider()
    assert provider is not None  # noqa: S101  (checked by _drm_session)
    challenge = request.body or b""
    if not challenge or len(challenge) > drm.MAX_CHALLENGE_BYTES:
        ingest.license_refused(session, "invalid_request")
        return _error("invalid_request", "Send the CDM's license challenge as the body.", 400)
    info = session["drm"]
    certificate = None
    if system == FAIRPLAY:
        certificate = drm.fairplay_certificate(session["org"])
        if certificate is None:
            ingest.license_refused(session, "certificate_missing")
            return _error("drm_not_enabled", "FairPlay needs the account's Apple certificate.", 403)
    try:
        policy = drm.license_policy(session, persistent=request.GET.get("offline") == "1")
    except ServiceError as exc:
        code = str(getattr(exc.detail, "code", "") or "license_refused")
        ingest.license_refused(session, code)
        return _error(code, str(exc.detail), exc.status_code)
    try:
        answer = provider.license_proxy(
            LicenseRequest(
                system=system,
                challenge=challenge,
                content_id=info["contentIds"][system],
                kid=info["kids"][system],
                policy=policy,
                user_id=session.get("userId", ""),
                session_id=session.get("sid", ""),
                certificate=certificate,
            )
        )
    except ProviderNotConfigured:
        return _error("drm_unavailable", "DRM playback is not configured.", 503)
    except LicenseError:
        ingest.license_refused(session, "license_failed")
        return _error("license_failed", "The DRM license service refused the request.", 502)
    ingest.license_issued(session)
    return HttpResponse(answer.body, content_type=answer.content_type, headers=NO_STORE)


def _license_view(system: str) -> Any:
    @csrf_exempt
    @require_POST
    def view(request: HttpRequest) -> HttpResponse:
        return _license(request, system)

    view.__name__ = f"{system}_license"
    view.__doc__ = f"{system} license: the session check, then the DRM provider's license."
    return view


widevine, playready, fairplay = (_license_view(system) for system in DRM_SYSTEMS)


@require_GET
def fairplay_certificate(request: HttpRequest) -> HttpResponse:
    """The account's Apple FairPlay certificate, which Safari needs before it makes an SPC."""
    session, error = _drm_session(request, FAIRPLAY)
    if error:
        return error
    assert session is not None  # noqa: S101
    certificate = drm.fairplay_certificate(session["org"])
    if certificate is None:
        return _error("drm_not_enabled", "FairPlay needs the account's Apple certificate.", 403)
    return HttpResponse(certificate, content_type="application/pkix-cert", headers=NO_STORE)
