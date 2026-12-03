"""Cloudflare Turnstile verification for public forms.

Uses the standard library so the check adds no dependency. It fails closed: a network error or a
malformed reply counts as a failed check. With no secret configured, checks pass only when DEBUG is
on, and a system check (``support.W001``) flags the missing secret in production.
"""

from __future__ import annotations

import json
import logging
from urllib.error import URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from django.conf import settings

logger = logging.getLogger(__name__)

VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify"
TIMEOUT_SECONDS = 5


def verify_turnstile(token: str, remote_ip: str | None = None) -> bool:
    secret: str = settings.TURNSTILE_SECRET_KEY
    if not secret:
        if settings.DEBUG:
            logger.warning(
                "turnstile.skipped", extra={"reason": "no TURNSTILE_SECRET_KEY in DEBUG"}
            )
            return True
        logger.error("turnstile.misconfigured")
        return False
    if not token or len(token) > 2048:
        return False

    data = {"secret": secret, "response": token}
    if remote_ip:
        data["remoteip"] = remote_ip
    request = Request(
        VERIFY_URL,
        data=urlencode(data).encode(),
        headers={"Content-Type": "application/x-www-form-urlencoded"},
        method="POST",
    )
    try:
        with urlopen(request, timeout=TIMEOUT_SECONDS) as response:  # noqa: S310 - fixed https URL
            payload = json.loads(response.read().decode())
    except (URLError, TimeoutError, ValueError) as exc:
        logger.warning("turnstile.unreachable", extra={"error": str(exc)})
        return False
    ok = bool(payload.get("success"))
    if not ok:
        logger.info("turnstile.rejected", extra={"codes": payload.get("error-codes", [])})
    return ok
