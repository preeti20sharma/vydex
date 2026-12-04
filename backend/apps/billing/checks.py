from __future__ import annotations

from typing import Any

from django.conf import settings
from django.core.checks import CheckMessage, Error, register


@register(deploy=True)
def payment_provider_is_real(app_configs: Any, **kwargs: Any) -> list[CheckMessage]:
    """The fake provider marks every order paid: never in production."""
    from .providers import PROVIDERS

    name = str(settings.PAYMENT_PROVIDER).lower()
    if name not in PROVIDERS:
        return [
            Error(
                f"PAYMENT_PROVIDER={name!r} is not a known provider.",
                hint=f"Use one of: {', '.join(sorted(PROVIDERS))}.",
                id="billing.E001",
            )
        ]
    if name == "fake":
        return [
            Error(
                "PAYMENT_PROVIDER=fake completes every order without payment.",
                hint="Use PAYMENT_PROVIDER=manual (invoices paid by bank transfer) in production.",
                id="billing.E002",
            )
        ]
    return []
