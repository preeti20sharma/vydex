"""Which DRM systems a playback session gets, offline rentals, and license policies.

**Systems per session.** A video packaged with DRM (``ContentKey.wrapping == "drm"``) offers:

* Widevine and PlayReady when its DASH package is CENC and the provider supports them;
* FairPlay when its HLS package is CBCS, the provider supports it, the plan includes it (the
  trial ``excludes`` it in ``plans.json``) and the account uploaded its Apple certificate on the
  Security page.

The plan must include ``drm`` (every VOD plan does). Videos without DRM packages play on the
Encrypted tier exactly as before.

**Offline** (``offline: {allowed, rentalSeconds}`` in the OTP API and policies) is accepted only
when the provider issues persistent licenses and the plan includes ``offline``; otherwise it is
refused with ``offline_unavailable`` (or ``402 plan_feature_unavailable``). The rental clock
starts at the session's first persistent license: later persistent requests in that session
get what is left of it, and none once it has run out (``rental_expired``).
"""

from __future__ import annotations

import time
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import TYPE_CHECKING, Any

from django.core.cache import cache

from apps.core.exceptions import ServiceError

from .models import ContentKey
from .providers import (
    CBCS_SYSTEMS,
    CENC_SYSTEMS,
    DRM_WRAPPING,
    FAIRPLAY,
    SYSTEM_LABELS,
    DrmProvider,
    LicensePolicy,
    drm_provider,
)

if TYPE_CHECKING:
    from apps.accounts.models import Organization
    from apps.videos.models import Video

ENCRYPTED_LABEL = "Encrypted"
MIN_RENTAL_SECONDS = 60 * 60
MAX_RENTAL_SECONDS = 365 * 24 * 60 * 60
DEFAULT_RENTAL_SECONDS = 7 * 24 * 60 * 60
MAX_CHALLENGE_BYTES = 64 * 1024
FEATURE_CACHE_SECONDS = 60


def bad(code: str, message: str, status: int = 400) -> ServiceError:
    return ServiceError(code, message, status)


# ----------------------------------------------------------------------------- packaging


def content_id(video: Video, package: str) -> str:
    """The provider's content id for one package of one version. DASH (CENC) and HLS (CBCS)
    get separate keys: one key must not be used under two encryption schemes."""
    return f"{video.public_id}-v{video.version}-{package}"


def label(systems: list[str]) -> str:
    """The session's ``encryption`` label: "Encrypted" or "DRM (Widevine, PlayReady, ...)"."""
    if not systems:
        return ENCRYPTED_LABEL
    return f"DRM ({', '.join(SYSTEM_LABELS[s] for s in systems)})"


# ----------------------------------------------------------------------------- plan


def _subscription_features(org: Organization) -> tuple[dict[str, Any], set[str]]:
    from apps.analytics import gating
    from apps.billing.services import current_subscription

    subscription = current_subscription(org)
    excluded = set(subscription.excluded_features or []) if subscription else set()
    return gating.features(org), excluded


def plan_flags(org_id: str) -> dict[str, bool]:
    """``drm``, ``fairplay`` and ``offline`` for the organization's plan, cached for a minute
    (the license service asks on every request)."""
    key = f"drm-plan:{org_id}"
    cached = cache.get(key)
    if isinstance(cached, dict):
        return cached
    from apps.accounts.models import Organization

    org = Organization.objects.filter(pk=org_id).first()
    flags = {"drm": False, "fairplay": False, "offline": False}
    if org is not None:
        features, excluded = _subscription_features(org)
        drm = bool(features.get("drm"))
        flags = {
            "drm": drm,
            # FairPlay rides on the plan's DRM unless the subscription leaves it out (trial).
            "fairplay": drm and FAIRPLAY not in excluded,
            "offline": drm and bool(features.get("offline")),
        }
    cache.set(key, flags, timeout=FEATURE_CACHE_SECONDS)
    return flags


def drm_allowed(org_id: str) -> bool:
    return plan_flags(str(org_id))["drm"]


def fairplay_allowed(org_id: str) -> bool:
    return plan_flags(str(org_id))["fairplay"]


def fairplay_certificate(org_id: str) -> bytes | None:
    """The account's Apple FairPlay certificate (DER), stored encrypted by the Security page."""
    import base64

    from apps.analytics.models import SecuritySettings
    from apps.license.keys import decrypt_text

    row = (
        SecuritySettings.unscoped.filter(organization_id=org_id)
        .only("fairplay_certificate")
        .first()
    )
    if row is None or not row.fairplay_certificate:
        return None
    return base64.b64decode(decrypt_text(row.fairplay_certificate))


# ----------------------------------------------------------------------------- sessions


@dataclass(frozen=True)
class SessionDrm:
    systems: list[str]
    content_ids: dict[str, str]  # system -> content id
    kids: dict[str, str]  # system -> key id
    packaged: bool  # the video has DRM packages at all


def for_video(org_id: str, video: Video, rows: list[ContentKey]) -> SessionDrm:
    """The DRM systems a session for this video gets, from its content-key rows."""
    drm_rows = {row.package: row for row in rows if row.wrapping == DRM_WRAPPING}
    if not drm_rows:
        return SessionDrm([], {}, {}, packaged=False)
    provider = drm_provider()
    if provider is None or not drm_allowed(org_id):
        return SessionDrm([], {}, {}, packaged=True)
    systems: list[str] = []
    content_ids: dict[str, str] = {}
    kids: dict[str, str] = {}

    def add(system: str, row: ContentKey) -> None:
        systems.append(system)
        content_ids[system] = content_id(video, row.package)
        kids[system] = row.kid

    dash = drm_rows.get("dash")
    if dash is not None:
        for system in CENC_SYSTEMS:
            if system in provider.systems:
                add(system, dash)
    hls = drm_rows.get("hls")
    if (
        hls is not None
        and FAIRPLAY in provider.systems
        and fairplay_allowed(org_id)
        and fairplay_certificate(org_id) is not None
    ):
        for system in CBCS_SYSTEMS:
            add(system, hls)
    return SessionDrm(systems, content_ids, kids, packaged=True)


def response_block(
    session_drm: SessionDrm, offline: dict[str, Any], license_base: str
) -> dict[str, Any]:
    """The session response's ``drm`` block."""
    provider = drm_provider() if session_drm.systems else None
    urls = {system: f"{license_base}/v1/{system}" for system in session_drm.systems}
    allowed = bool(offline.get("allowed")) and bool(session_drm.systems)
    return {
        "provider": provider.name if provider else None,
        "systems": list(session_drm.systems),
        "licenseUrls": urls,
        "fairplayCertificateUrl": (
            f"{license_base}/v1/fairplay/certificate" if FAIRPLAY in session_drm.systems else None
        ),
        "offline": {
            "allowed": allowed,
            "rentalSeconds": int(offline.get("rentalSeconds") or 0) if allowed else 0,
        },
    }


def none_block() -> dict[str, Any]:
    """A session with no DRM (live streams, Encrypted-tier videos)."""
    return response_block(SessionDrm([], {}, {}, packaged=False), {}, "")


# ----------------------------------------------------------------------------- offline


def video_has_drm(video: Video) -> bool:
    return ContentKey.unscoped.filter(
        video=video, version=video.version, wrapping=DRM_WRAPPING
    ).exists()


def parse_offline(
    value: Any, org: Organization | None, provider: DrmProvider | None = None
) -> dict[str, Any]:
    """OTP or policy ``offline`` -> ``{"allowed": False}`` or ``{"allowed": True,
    "rentalSeconds": n}``. ``rentalSeconds`` is 3600 to 31536000 (default 7 days)."""
    if value in (None, "", {}):
        return {"allowed": False}
    if not isinstance(value, dict):
        raise bad(
            "invalid_offline",
            'offline must be an object like {"allowed": true, "rentalSeconds": 86400}.',
        )
    allowed = value.get("allowed", False)
    if not isinstance(allowed, bool):
        raise bad("invalid_offline", "offline.allowed must be true or false.")
    if not allowed:
        return {"allowed": False}
    provider = provider or drm_provider()
    if provider is None or not provider.persistent_licenses:
        raise bad(
            "offline_unavailable",
            "Offline playback needs a DRM provider with persistent licenses, which is not "
            "configured.",
        )
    if org is not None and not plan_flags(str(org.pk))["offline"]:
        from apps.analytics import gating

        plan = gating.required_plan("offline")
        name = plan["name"] if plan else "a higher"
        raise bad(
            "plan_feature_unavailable",
            f"Your plan doesn't include offline downloads. Upgrade to the {name} plan or above.",
            402,
        )
    rental = value.get("rentalSeconds", DEFAULT_RENTAL_SECONDS)
    if rental in (None, ""):
        rental = DEFAULT_RENTAL_SECONDS
    if isinstance(rental, bool) or not isinstance(rental, int | str):
        raise bad("invalid_offline", "offline.rentalSeconds must be a whole number of seconds.")
    try:
        seconds = int(rental)
    except ValueError as exc:
        raise bad(
            "invalid_offline", "offline.rentalSeconds must be a whole number of seconds."
        ) from exc
    if not MIN_RENTAL_SECONDS <= seconds <= MAX_RENTAL_SECONDS:
        raise bad(
            "invalid_offline",
            f"offline.rentalSeconds is {MIN_RENTAL_SECONDS} to {MAX_RENTAL_SECONDS} seconds.",
        )
    return {"allowed": True, "rentalSeconds": seconds}


def _at(ts: float) -> datetime:
    return datetime.fromtimestamp(ts, tz=UTC)


def license_policy(
    session: dict[str, Any], *, persistent: bool, now: float | None = None
) -> LicensePolicy:
    """What a license for this session may allow. A streaming license lasts as long as the
    session; a persistent (offline) one as long as what is left of the rental."""
    now = time.time() if now is None else now
    if not persistent:
        expires = float(session.get("exp", now))
        return LicensePolicy(False, max(0, int(expires - now)), _at(expires))
    offline = session.get("offline") or {}
    if not offline.get("allowed"):
        raise bad("offline_not_allowed", "This playback does not allow offline downloads.", 403)
    rental = int(offline.get("rentalSeconds") or 0)
    key = f"offline-rental:{session.get('sid', '')}"
    # The start is kept for longer than the session can live, so it can never be reset while
    # the session can still ask for licenses.
    keep = max(0, int(float(session.get("exp", now)) - now)) + rental + 60
    cache.add(key, now, timeout=keep)
    started = cache.get(key)
    if not isinstance(started, int | float):
        raise bad("rental_expired", "The offline rental period has ended.", 403)
    expires = float(started) + rental
    if now >= expires:
        raise bad("rental_expired", "The offline rental period has ended.", 403)
    return LicensePolicy(True, int(expires - now), _at(expires), rental)
