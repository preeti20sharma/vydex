"""The payment provider interface.

Billing never talks to a payment processor directly: it asks the provider named by
``PAYMENT_PROVIDER`` to take payment for an invoice, and applies whatever the provider reports back
(``services.apply_event``). Two providers ship, neither of them a paid vendor:

``manual`` (default)
    The invoice is issued "awaiting payment" with bank-transfer instructions from settings. Staff
    mark it paid in the Django admin (or ``POST /api/app/billing/staff/invoices/<id>/mark-paid/``),
    which activates the order.
``fake``
    Completes every checkout at once. For tests and local demos only; ``check --deploy`` refuses it.

Adding a real processor (Stripe, Razorpay, Paddle...) means one new module here that implements
``PaymentProvider`` and an entry in ``providers.PROVIDERS``:

* ``create_checkout`` creates the processor's checkout or payment link for the invoice total and
  returns ``Checkout(status="redirect", redirect_url=...)``. Put the invoice number in the
  processor's metadata so the webhook can find it again.
* ``parse_webhook`` verifies the processor's signature on ``POST /api/billing/webhook/`` and turns
  a "payment succeeded" (or refunded) event into a ``PaymentEvent``; billing does the rest,
  idempotently, so redelivered webhooks are harmless.
* ``confirm`` asks the processor about an invoice when the customer returns from checkout, so the
  dashboard can show "paid" before the webhook lands.
* ``refund`` calls the processor's refund API.
* ``payment_methods`` lists the saved methods the processor reports (brand, last four digits,
  expiry). Card numbers never reach this backend and are never stored.

Overage is never charged automatically, whatever the provider: only invoices a person created by
buying something are ever sent to ``create_checkout``.
"""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from decimal import Decimal
from typing import TYPE_CHECKING, Literal

if TYPE_CHECKING:
    from django.http import HttpRequest

    from apps.accounts.models import Organization
    from apps.billing.models import Invoice, Payment

CheckoutStatus = Literal["awaiting_payment", "paid", "redirect"]
EventStatus = Literal["succeeded", "failed", "refunded"]


class ProviderError(Exception):
    """The provider refused (bad webhook signature, processor error...)."""

    def __init__(self, code: str, message: str, status: int = 400) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status = status


@dataclass(frozen=True)
class Checkout:
    status: CheckoutStatus
    instructions: list[str] = field(default_factory=list)
    redirect_url: str = ""
    reference: str = ""
    method: str = ""


@dataclass(frozen=True)
class PaymentEvent:
    invoice_number: str
    status: EventStatus
    reference: str = ""
    amount: Decimal | None = None  # None: the invoice total
    method: str = ""


@dataclass(frozen=True)
class PaymentMethod:
    kind: str  # bank_transfer, card, upi...
    label: str
    details: list[tuple[str, str]] = field(default_factory=list)
    instructions: str = ""
    is_default: bool = False


class PaymentProvider(ABC):
    name: str
    label: str
    #: Whether a checkout can complete during the request (no human or redirect in between).
    instant: bool = False

    @abstractmethod
    def create_checkout(self, invoice: Invoice) -> Checkout:
        """Start taking payment for an open invoice."""

    @abstractmethod
    def parse_webhook(self, request: HttpRequest) -> PaymentEvent | None:
        """Verify and read a processor webhook. ``None``: this provider has no webhooks."""

    @abstractmethod
    def confirm(self, invoice: Invoice) -> PaymentEvent | None:
        """Ask the processor whether an invoice is paid. ``None``: nothing to report yet."""

    @abstractmethod
    def refund(self, payment: Payment, amount: Decimal) -> PaymentEvent:
        """Return money for a payment."""

    @abstractmethod
    def payment_methods(self, org: Organization) -> list[PaymentMethod]:
        """How this organization can pay, as the provider reports it."""
