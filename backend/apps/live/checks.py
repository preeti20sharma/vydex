from __future__ import annotations

from typing import Any

from django.conf import settings
from django.core.checks import CheckMessage, Info, Warning, register

HINT = (
    'Generate one with `python -c "import secrets; print(secrets.token_urlsafe(32))"` and give the '
    "same value to the API and the MediaMTX container."
)


@register(deploy=True)
def live_hook_secret_configured(app_configs: Any, **kwargs: Any) -> list[CheckMessage]:
    """Without LIVE_HOOK_SECRET every MediaMTX hook is refused (live ingest is off); a short or
    development value makes the internal hooks guessable."""
    secret = str(getattr(settings, "LIVE_HOOK_SECRET", "") or "")
    if not secret:
        return [
            Info(
                "LIVE_HOOK_SECRET is empty, so live ingest is off (every MediaMTX hook is refused).",
                hint=HINT,
                id="live.I001",
            )
        ]
    if len(secret) < 32 or secret.startswith("dev-only"):
        return [
            Warning(
                "LIVE_HOOK_SECRET is short or the development value: the internal live hooks "
                "are guessable.",
                hint=HINT,
                id="live.W001",
            )
        ]
    return []
