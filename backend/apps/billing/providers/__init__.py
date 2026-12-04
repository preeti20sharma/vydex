"""Payment providers. ``get_provider()`` returns the one ``PAYMENT_PROVIDER`` names."""

from __future__ import annotations

from django.conf import settings

from .base import (
    Checkout,
    PaymentEvent,
    PaymentMethod,
    PaymentProvider,
    ProviderError,
)
from .fake import FakeProvider
from .manual import ManualProvider

PROVIDERS: dict[str, type[PaymentProvider]] = {
    ManualProvider.name: ManualProvider,
    FakeProvider.name: FakeProvider,
}


def get_provider(name: str | None = None) -> PaymentProvider:
    key = (name or settings.PAYMENT_PROVIDER or "manual").lower()
    try:
        return PROVIDERS[key]()
    except KeyError as exc:
        raise ProviderError(
            "unknown_provider", f"PAYMENT_PROVIDER={key!r} is not one of {sorted(PROVIDERS)}."
        ) from exc


__all__ = [
    "PROVIDERS",
    "Checkout",
    "PaymentEvent",
    "PaymentMethod",
    "PaymentProvider",
    "ProviderError",
    "get_provider",
]
