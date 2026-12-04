"""Manual payments: an invoice with bank-transfer instructions that staff mark paid."""

from __future__ import annotations

from decimal import Decimal
from typing import TYPE_CHECKING

from django.conf import settings

from .base import Checkout, PaymentEvent, PaymentMethod, PaymentProvider

if TYPE_CHECKING:
    from django.http import HttpRequest

    from apps.accounts.models import Organization
    from apps.billing.models import Invoice, Payment

METHOD = "Bank transfer"


def _details() -> list[tuple[str, str]]:
    """``BILLING_BANK_DETAILS`` lines such as ``IBAN: GB00 ...`` as (label, value) pairs."""
    pairs: list[tuple[str, str]] = []
    for line in settings.BILLING_BANK_DETAILS:
        label, _, value = line.partition(":")
        pairs.append((label.strip(), value.strip()) if value else ("", label.strip()))
    return pairs


class ManualProvider(PaymentProvider):
    name = "manual"
    label = "Bank transfer (invoice)"
    instant = False

    def create_checkout(self, invoice: Invoice) -> Checkout:
        lines = [
            f"Pay {invoice.total} {invoice.currency} by bank transfer and quote the invoice "
            f"number {invoice.number} as the payment reference.",
        ]
        details = _details()
        if details:
            lines += [f"{k}: {v}" if k else v for k, v in details]
        else:
            lines.append(
                f"Our team will email the bank details to {invoice.bill_to_email or 'you'} "
                "with this invoice."
            )
        lines.append(
            "Your order is activated as soon as the payment arrives, usually within one "
            "business day. Nothing is charged automatically."
        )
        return Checkout(status="awaiting_payment", instructions=lines, method=METHOD)

    def parse_webhook(self, request: HttpRequest) -> PaymentEvent | None:
        return None  # staff confirm manual payments

    def confirm(self, invoice: Invoice) -> PaymentEvent | None:
        return None

    def refund(self, payment: Payment, amount: Decimal) -> PaymentEvent:
        # The money goes back by bank transfer, outside this system; record that it did.
        return PaymentEvent(
            invoice_number=payment.invoice.number,
            status="refunded",
            reference=f"refund-{payment.reference or payment.pk}",
            amount=amount,
            method=METHOD,
        )

    def payment_methods(self, org: Organization) -> list[PaymentMethod]:
        return [
            PaymentMethod(
                kind="bank_transfer",
                label=METHOD,
                details=_details(),
                instructions=(
                    "Each order raises an invoice. Pay it by bank transfer, quoting the invoice "
                    "number; we activate the order when the payment arrives."
                ),
                is_default=True,
            )
        ]
