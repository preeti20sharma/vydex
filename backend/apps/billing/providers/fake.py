"""A provider that completes every payment at once. Tests and local demos only."""

from __future__ import annotations

import json
import secrets
from decimal import Decimal, InvalidOperation
from typing import TYPE_CHECKING

from .base import Checkout, PaymentEvent, PaymentMethod, PaymentProvider, ProviderError

if TYPE_CHECKING:
    from django.http import HttpRequest

    from apps.accounts.models import Organization
    from apps.billing.models import Invoice, Payment

METHOD = "Test card ending 4242"


class FakeProvider(PaymentProvider):
    name = "fake"
    label = "Test payments (fake)"
    instant = True

    def create_checkout(self, invoice: Invoice) -> Checkout:
        return Checkout(
            status="paid",
            reference=f"fake_{secrets.token_hex(8)}",
            method=METHOD,
            instructions=["Test mode: the payment completed at once. No money moved."],
        )

    def parse_webhook(self, request: HttpRequest) -> PaymentEvent | None:
        """Accepts ``{"invoice": "<number>", "status": "succeeded"|"failed"|"refunded"}``."""
        try:
            body = json.loads(request.body or b"{}")
            status = body.get("status", "succeeded")
            amount = body.get("amount")
            if status not in ("succeeded", "failed", "refunded") or not body.get("invoice"):
                raise ValueError(status)
            return PaymentEvent(
                invoice_number=str(body["invoice"]),
                status=status,
                reference=str(body.get("reference") or f"fake_{secrets.token_hex(8)}"),
                amount=None if amount is None else Decimal(str(amount)),
                method=METHOD,
            )
        except (ValueError, InvalidOperation, AttributeError) as exc:
            raise ProviderError("invalid_webhook", "This webhook body is not valid.") from exc

    def confirm(self, invoice: Invoice) -> PaymentEvent | None:
        return PaymentEvent(
            invoice_number=invoice.number,
            status="succeeded",
            reference=f"fake_{secrets.token_hex(8)}",
            method=METHOD,
        )

    def refund(self, payment: Payment, amount: Decimal) -> PaymentEvent:
        return PaymentEvent(
            invoice_number=payment.invoice.number,
            status="refunded",
            reference=f"fake_refund_{secrets.token_hex(6)}",
            amount=amount,
            method=METHOD,
        )

    def payment_methods(self, org: Organization) -> list[PaymentMethod]:
        return [
            PaymentMethod(
                kind="card",
                label=METHOD,
                details=[("Brand", "Test card"), ("Number", "•••• 4242")],
                instructions="Test mode: payments complete instantly and no money moves.",
                is_default=True,
            )
        ]
