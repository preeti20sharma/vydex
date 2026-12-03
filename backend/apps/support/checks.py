from __future__ import annotations

from typing import Any

from django.conf import settings
from django.core.checks import CheckMessage, Warning, register


@register(deploy=True)
def turnstile_secret_configured(app_configs: Any, **kwargs: Any) -> list[CheckMessage]:
    """Without a Turnstile secret every public form submission is rejected in production."""
    if settings.TURNSTILE_SECRET_KEY:
        return []
    return [
        Warning(
            "TURNSTILE_SECRET_KEY is not set, so the contact and affiliate forms reject every "
            "submission.",
            hint="Set TURNSTILE_SECRET_KEY to the secret of your Cloudflare Turnstile widget.",
            id="support.W001",
        )
    ]
