"""Mobile app integrity verdicts (``POST /v1/playback/integrity``).

The mobile SDKs ask the platform for an integrity verdict token (Play Integrity on Android, App
Attest on iOS) and send it here with their playback session token. Brief section 11 scores
emulators, rooted or jailbroken devices, tampered and duplicate apps from these verdicts.

**Stub mode** (``APP_INTEGRITY_MODE=stub``, the only mode in this build) does not verify the
token: verifying needs the account owner's own Google Cloud project (Play Integrity's
``decodeIntegrityToken``) and Apple team credentials (App Attest attestation and assertion
checks). Both are free platform services, but they need your accounts, so they are not set up
here. Each verdict is recorded as an ``app_integrity`` security event with the verdict
``unverified`` and a hash of the token (never the token itself), and nothing is blocked.

To verify for real, decode the token with the platform's API, map its labels (for example
``MEETS_DEVICE_INTEGRITY`` missing, an unrecognised app, an App Attest counter that went back) to
piracy findings, and answer ``verified`` or ``failed``.
"""

from __future__ import annotations

import hashlib
from typing import Any

from django.conf import settings

from . import ingest

PLATFORMS = {"android": "play_integrity", "ios": "app_attest"}
REASON = "app_integrity"
UNVERIFIED = "unverified"


def mode() -> str:
    return str(getattr(settings, "APP_INTEGRITY_MODE", "stub") or "stub")


def record(
    session: dict[str, Any], *, platform: str, token: str, app_id: str = ""
) -> dict[str, Any]:
    """Record one verdict for a playback session; answers what the SDK should know."""
    provider = PLATFORMS[platform]
    digest = hashlib.sha256(token.encode()).hexdigest()[:16]
    detail = f"{UNVERIFIED} {provider} app={app_id[:60] or '-'} token={digest}"
    ingest.write(
        security=[
            ingest.security_row(session["org"], session, REASON, blocked=False, detail=detail)
        ]
    )
    return {
        "verdict": UNVERIFIED,
        "mode": mode(),
        "provider": provider,
        "message": (
            "Recorded without verification: verifying Play Integrity and App Attest verdicts "
            "needs the account's Google and Apple credentials."
        ),
    }
