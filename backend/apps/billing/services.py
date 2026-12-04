"""Subscription lifecycle, orders, invoices and payments.

Trial: ``start_trial`` at signup. Expiry: ``expire_lapsed`` daily.

Buying (``create_order``): an order for a plan or a top-up pack raises an invoice, numbered when it
is issued (``INV-2026-00042``), and the payment provider takes it from there (see
``providers.base``). When the invoice is paid (``mark_paid``, from the provider, the admin action
or the staff endpoint) the order is fulfilled (``fulfil``):

* **New**: no paid plan of that kind in force (none yet, the trial, or an ended one). The plan
  starts when the invoice is paid and runs for the period bought. A running trial is closed.
* **Renewal**: the same plan is in force. Its end date moves out by the period bought, counted
  from the current end date, so paying early loses nothing.
* **Plan change** (upgrade or downgrade): another plan of that kind is in force. The new plan
  starts at once when paid; the old one is closed, and the unused part of what was paid for it is
  credited on the new invoice, prorated by the second at the time of ordering and capped at the
  new plan's price.
* **Top-up**: bandwidth packs add to the current month of the plan; storage packs add to storage
  until the plan's end date (and are priced for each month left). Both use the plan's overage
  rate. Top-ups need a paid plan in force.

Overage is never charged automatically; only orders someone placed raise invoices.
"""

from __future__ import annotations

import importlib
import math
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal
from typing import Any

import structlog
from django.conf import settings
from django.core.cache import cache
from django.db import transaction
from django.db.models import Case, IntegerField, Value, When
from django.utils import timezone

from apps.accounts.models import Organization, User
from apps.core import audit
from apps.core.exceptions import ServiceError
from apps.core.tenancy import tenant_context

from . import plans
from .models import (
    ZERO,
    Invoice,
    InvoiceCounter,
    InvoiceLine,
    Order,
    Payment,
    Subscription,
    TopUp,
)
from .plans import trial_terms

log = structlog.get_logger(__name__)

TRIAL_PLAN_ID = "trial"
_CURRENT = [Subscription.Status.TRIALING, Subscription.Status.ACTIVE]
CENT = Decimal("0.01")


def start_trial(org: Organization) -> Subscription:
    """Give a new organization the free trial described in plans.json. Idempotent."""
    with tenant_context(org):
        existing = Subscription.objects.filter(kind=Subscription.Kind.VOD).first()
        if existing is not None:
            return existing
        terms = trial_terms()
        now = timezone.now()
        return Subscription.objects.create(
            organization=org,
            kind=Subscription.Kind.VOD,
            plan_id=TRIAL_PLAN_ID,
            status=Subscription.Status.TRIALING,
            starts_at=now,
            expires_at=now + timedelta(days=terms.days),
            bandwidth_gb=terms.bandwidth_gb,
            storage_gb=terms.storage_gb,
            max_videos=terms.max_videos,
            seats=terms.seats,
            excluded_features=list(terms.excluded_features),
        )


def current_subscription(
    org: Organization, kind: str = Subscription.Kind.VOD
) -> Subscription | None:
    """The trial or plan in force, or else the most recent one that has ended."""
    in_force_first = Case(
        When(status__in=_CURRENT, then=Value(0)), default=Value(1), output_field=IntegerField()
    )
    return (
        Subscription.unscoped.filter(organization=org, kind=kind)
        .order_by(in_force_first, "-starts_at")
        .first()
    )


def current_subscriptions(org: Organization) -> list[Subscription]:
    """The VOD subscription (always, if there ever was one) and the live one if in force."""
    result = []
    vod = current_subscription(org, Subscription.Kind.VOD)
    if vod is not None:
        result.append(vod)
    live = current_subscription(org, Subscription.Kind.LIVE)
    if live is not None and (live.is_current or vod is None):
        result.append(live)
    return result


def seat_limit(org: Organization) -> int | None:
    """Seats of the plans in force (the larger, with both a VOD and a live plan). With none in
    force, the last VOD plan's seats still apply, so a lapsed account cannot grow its team."""
    current = [
        s.seats
        for kind in Subscription.Kind
        if (s := current_subscription(org, kind)) is not None and s.is_current
    ]
    if current:
        return max(current)
    vod = current_subscription(org)
    return vod.seats if vod else None


def expire_lapsed(now: datetime | None = None) -> int:
    """Mark trials and plans whose end date has passed as expired. Returns how many changed."""
    moment = now or timezone.now()
    lapsed = list(
        Subscription.unscoped.filter(status__in=_CURRENT, expires_at__lte=moment).values_list(
            "organization_id", flat=True
        )
    )
    changed = Subscription.unscoped.filter(status__in=_CURRENT, expires_at__lte=moment).update(
        status=Subscription.Status.EXPIRED, updated_at=moment, ended_reason="expired"
    )
    for org_id in set(lapsed):
        _forget_plan_cache(org_id)
    return changed


def _forget_plan_cache(org_id: Any) -> None:
    """Playback and live cache "plan in force" for a minute; drop it when a plan changes."""
    cache.delete_many([f"plan-ok:{org_id}", f"live-ok:{org_id}", f"bw-ok:{org_id}"])


# ============================================================================= quotes and orders


@dataclass
class QuoteLine:
    kind: str
    description: str
    unit_price: Decimal
    quantity: Decimal = Decimal("1")

    @property
    def amount(self) -> Decimal:
        return (self.unit_price * self.quantity).quantize(CENT, ROUND_HALF_UP)


@dataclass
class Quote:
    kind: str  # plan | topup
    action: str  # new | renewal | upgrade | topup
    catalog: str
    plan_id: str = ""
    plan_name: str = ""
    period: str = ""
    pack_id: str = ""
    currency: str = "USD"
    lines: list[QuoteLine] = field(default_factory=list)
    summary: str = ""

    @property
    def subtotal(self) -> Decimal:
        return max(ZERO, sum((line.amount for line in self.lines), ZERO))


def _refuse(code: str, message: str, status: int = 400) -> ServiceError:
    return ServiceError(code, message, status)


def _currency() -> str:
    return str(plans.load_plans()["currency"])


def _in_force_paid(org: Organization, kind: str) -> Subscription | None:
    sub = current_subscription(org, kind)
    if sub is None or not sub.is_current or sub.is_trial:
        return None
    return sub


def unused_credit(sub: Subscription, now: datetime | None = None) -> Decimal:
    """The unused share of what was paid for ``sub``, prorated by time."""
    now = now or timezone.now()
    total = (sub.expires_at - sub.starts_at).total_seconds()
    left = (sub.expires_at - now).total_seconds()
    if sub.amount_paid <= 0 or total <= 0 or left <= 0:
        return ZERO
    share = Decimal(left / total)
    return (sub.amount_paid * share).quantize(CENT, ROUND_HALF_UP)


def _period_label(offer: plans.Offer) -> str:
    if offer.period == plans.LITE_PLAN_ID:
        return f"{offer.days} days"
    return str(plans.periods()[offer.period]["label"]).lower()


def quote_plan(org: Organization, catalog: str, plan_id: str, period: str) -> Quote:
    try:
        offer = plans.offer(catalog, plan_id, period)
    except KeyError as exc:
        raise _refuse("unknown_plan", "That plan or billing period does not exist.") from exc
    if offer.price is None:
        raise _refuse(
            "contact_sales",
            f"{offer.name} is priced per contract. Contact sales from the pricing page.",
        )
    kind = Subscription.Kind.LIVE if catalog == "live" else Subscription.Kind.VOD
    current = _in_force_paid(org, kind)
    quote = Quote(
        kind=Order.Kind.PLAN,
        action=Order.Action.NEW,
        catalog=catalog,
        plan_id=plan_id,
        plan_name=offer.name,
        period=offer.period,
        currency=_currency(),
    )
    label = _period_label(offer)
    if current is None:
        quote.summary = f"{offer.name} starts when this invoice is paid and runs for {label}."
    elif current.plan_id == plan_id:
        if offer.period == plans.LITE_PLAN_ID:
            raise _refuse(
                "lite_no_renewal",
                "The Lite pass does not renew. Choose a plan to keep going after it ends.",
                409,
            )
        quote.action = Order.Action.RENEWAL
        quote.summary = (
            f"Adds {label} to your {offer.name} plan, counted from its current end date "
            f"({current.expires_at:%d %B %Y})."
        )
    else:
        if offer.period == plans.LITE_PLAN_ID:
            raise _refuse(
                "lite_unavailable",
                "The Lite pass is for accounts without a paid plan. Renew or change your plan "
                "instead.",
                409,
            )
        quote.action = Order.Action.UPGRADE
        old = plans.plan_name(catalog, current.plan_id)
        quote.summary = (
            f"{offer.name} replaces {old} as soon as this invoice is paid and runs for {label}. "
            f"The unused part of {old} is credited."
        )
    quote.lines.append(
        QuoteLine(
            kind=InvoiceLine.Kind.PLAN,
            description=f"{offer.name} plan, {label}",
            unit_price=offer.price,
        )
    )
    if quote.action == Order.Action.UPGRADE and current is not None:
        credit = min(unused_credit(current), offer.price)
        if credit > 0:
            quote.lines.append(
                QuoteLine(
                    kind=InvoiceLine.Kind.CREDIT,
                    description=(
                        f"Credit for unused {plans.plan_name(catalog, current.plan_id)} time "
                        f"(until {current.expires_at:%d %b %Y})"
                    ),
                    unit_price=-credit,
                )
            )
    return quote


def quote_topup(org: Organization, pack_id: str) -> Quote:
    from . import metering

    try:
        pack = plans.pack(pack_id)
    except KeyError as exc:
        raise _refuse("unknown_pack", "That top-up pack does not exist.") from exc
    sub = _in_force_paid(org, Subscription.Kind.VOD)
    if sub is None:
        raise _refuse(
            "topup_unavailable",
            "Top-up packs need a paid video plan in force. Choose a plan first.",
            409,
        )
    rates = plans.overage_rates("vod", sub.plan_id)
    rate = rates.get("bandwidthGB" if pack.kind == TopUp.Kind.BANDWIDTH else "storageGB")
    if rate is None:
        raise _refuse(
            "topup_unavailable", "Your plan has custom terms. Contact sales to add capacity.", 409
        )
    quote = Quote(
        kind=Order.Kind.TOPUP,
        action=Order.Action.TOPUP,
        catalog="vod",
        pack_id=pack.id,
        currency=_currency(),
    )
    if pack.kind == TopUp.Kind.BANDWIDTH:
        _start, end = metering.month_bounds(sub)
        quote.lines.append(
            QuoteLine(
                kind=InvoiceLine.Kind.TOPUP,
                description=f"{pack.gb} GB bandwidth top-up at {rate}/GB",
                unit_price=(rate * pack.gb).quantize(CENT, ROUND_HALF_UP),
            )
        )
        quote.summary = (
            f"Adds {pack.gb} GB to this month's bandwidth (until {end - timedelta(days=1):%d %b})."
        )
    else:
        months = max(1, math.ceil(sub.days_left() / 30))
        quote.lines.append(
            QuoteLine(
                kind=InvoiceLine.Kind.TOPUP,
                description=(
                    f"{pack.gb} GB storage top-up at {rate}/GB a month, until "
                    f"{sub.expires_at:%d %b %Y}"
                ),
                unit_price=(rate * pack.gb).quantize(CENT, ROUND_HALF_UP),
                quantity=Decimal(months),
            )
        )
        quote.summary = (
            f"Adds {pack.gb} GB of storage until your plan ends on {sub.expires_at:%d %B %Y} "
            f"({months} {'month' if months == 1 else 'months'})."
        )
    return quote


def quote(org: Organization, data: dict[str, Any]) -> Quote:
    if data.get("type") == Order.Kind.TOPUP:
        return quote_topup(org, str(data.get("pack_id") or ""))
    return quote_plan(
        org,
        str(data.get("catalog") or "vod"),
        str(data.get("plan_id") or ""),
        str(data.get("period") or ""),
    )


# ============================================================================= invoices


def tax_for(org: Organization, subtotal: Decimal) -> tuple[str, Decimal, Decimal]:
    """(label, rate percent, amount). ``BILLING_TAX_HOOK`` may name a callable
    ``(org, subtotal) -> (label, rate, amount)`` for real tax rules; otherwise the flat
    ``BILLING_TAX_RATE`` applies (0 by default)."""
    hook = getattr(settings, "BILLING_TAX_HOOK", "")
    if hook:
        module, _, name = hook.rpartition(".")
        label, rate, amount = getattr(importlib.import_module(module), name)(org, subtotal)
        return str(label), Decimal(rate), Decimal(amount).quantize(CENT, ROUND_HALF_UP)
    rate = Decimal(str(settings.BILLING_TAX_RATE))
    amount = (subtotal * rate / 100).quantize(CENT, ROUND_HALF_UP)
    return str(settings.BILLING_TAX_LABEL), rate, amount


def next_invoice_number(moment: datetime | None = None) -> str:
    """``<prefix>-<year>-<00001>``: gapless per year, safe under concurrent orders."""
    year = (moment or timezone.now()).year
    with transaction.atomic():
        InvoiceCounter.objects.get_or_create(year=year)
        counter = InvoiceCounter.objects.select_for_update().get(year=year)
        counter.last += 1
        counter.save(update_fields=["last"])
    return f"{settings.BILLING_INVOICE_PREFIX}-{year}-{counter.last:05d}"


def build_invoice(org: Organization, q: Quote, order: Order | None, user: User | None) -> Invoice:
    """A draft invoice with the quote's lines, tax and totals."""
    subtotal = q.subtotal
    label, rate, tax = tax_for(org, subtotal)
    with tenant_context(org):
        invoice = Invoice.objects.create(
            organization=org,
            order=order,
            currency=q.currency,
            subtotal=subtotal,
            tax_label=label,
            tax_rate=rate,
            tax=tax,
            total=subtotal + tax,
            bill_to_name=org.name,
            bill_to_email=user.email if user else "",
            notes=q.summary,
        )
    InvoiceLine.objects.bulk_create(
        InvoiceLine(
            invoice=invoice,
            kind=line.kind,
            description=line.description,
            quantity=line.quantity,
            unit_price=line.unit_price,
            amount=line.amount,
        )
        for line in q.lines
    )
    return invoice


def issue(invoice: Invoice, provider_name: str) -> Invoice:
    """Draft to open: give it a number and a due date."""
    if invoice.status != Invoice.Status.DRAFT:
        return invoice
    now = timezone.now()
    invoice.number = next_invoice_number(now)
    invoice.status = Invoice.Status.OPEN
    invoice.issued_at = now
    invoice.due_at = now + timedelta(days=settings.BILLING_INVOICE_DUE_DAYS)
    invoice.provider = provider_name
    with tenant_context(invoice.organization):
        invoice.save()
    return invoice


@dataclass
class OrderResult:
    order: Order
    invoice: Invoice
    checkout_status: str
    instructions: list[str]
    redirect_url: str


@transaction.atomic
def create_order(
    org: Organization, user: User | None, data: dict[str, Any], request: Any = None
) -> OrderResult:
    """Place an order: invoice it, and hand it to the payment provider."""
    from .providers import get_provider

    q = quote(org, data)
    provider = get_provider()
    with tenant_context(org):
        order = Order.objects.create(
            organization=org,
            kind=q.kind,
            action=q.action,
            catalog=q.catalog,
            plan_id=q.plan_id,
            period=q.period,
            pack_id=q.pack_id,
            created_by=user,
        )
    invoice = issue(build_invoice(org, q, order, user), provider.name)
    with tenant_context(org):
        audit.record(
            organization=org,
            actor=user,
            action="billing.order_created",
            target=order,
            request=request,
            invoice=invoice.number,
            total=str(invoice.total),
        )
    if invoice.total <= 0:
        # A plan change fully covered by the credit: nothing to pay.
        mark_paid(invoice, provider="credit", reference="credit", method="Account credit")
        return OrderResult(order, invoice, "paid", [], "")
    checkout = provider.create_checkout(invoice)
    if checkout.reference:
        invoice.provider_ref = checkout.reference
        with tenant_context(org):
            invoice.save(update_fields=["provider_ref", "updated_at"])
    if checkout.status == "paid":
        mark_paid(
            invoice, provider=provider.name, reference=checkout.reference, method=checkout.method
        )
    else:
        _notify_invoice(invoice, checkout.instructions)
    invoice.refresh_from_db()
    order.refresh_from_db()
    return OrderResult(
        order, invoice, checkout.status, list(checkout.instructions), checkout.redirect_url
    )


def _notify_invoice(invoice: Invoice, instructions: list[str]) -> None:
    from workers.emails import send_templated_email

    from .metering import billing_recipients

    org = invoice.organization
    ctx = {
        "org_name": org.name,
        "number": invoice.number,
        "total": f"{invoice.total} {invoice.currency}",
        "due": invoice.due_at.strftime("%d %B %Y") if invoice.due_at else "",
        "instructions": instructions,
        "billing_url": f"{settings.DASHBOARD_URL}/billing?tab=history",
    }
    recipients = billing_recipients(org)
    if invoice.bill_to_email and invoice.bill_to_email not in recipients:
        recipients.append(invoice.bill_to_email)
    if recipients:
        send_templated_email.delay("billing_invoice_issued", recipients, ctx)
    staff = list(settings.BILLING_NOTIFY_EMAILS)
    if staff:
        admin_path = f"/admin/billing/invoice/{invoice.pk}/change/"
        send_templated_email.delay(
            "billing_staff_invoice", staff, {**ctx, "admin_url": f"{settings.API_URL}{admin_path}"}
        )


def void_invoice(invoice: Invoice, user: User | None = None, request: Any = None) -> Invoice:
    """Cancel an unpaid invoice and its order."""
    if invoice.status == Invoice.Status.PAID:
        raise _refuse("invoice_paid", "This invoice is paid and cannot be cancelled.", 409)
    if invoice.status == Invoice.Status.VOID:
        return invoice
    org = invoice.organization
    with tenant_context(org):
        invoice.status = Invoice.Status.VOID
        invoice.voided_at = timezone.now()
        invoice.save(update_fields=["status", "voided_at", "updated_at"])
        if invoice.order is not None and invoice.order.status == Order.Status.PENDING:
            invoice.order.status = Order.Status.CANCELLED
            invoice.order.save(update_fields=["status", "updated_at"])
        audit.record(
            organization=org,
            actor=user,
            action="billing.invoice_voided",
            target=invoice,
            request=request,
            invoice=invoice.number,
        )
    return invoice


# ============================================================================= payment and activation


@transaction.atomic
def mark_paid(
    invoice: Invoice,
    *,
    provider: str,
    reference: str = "",
    method: str = "",
    amount: Decimal | None = None,
    actor: User | None = None,
    note: str = "",
) -> Invoice:
    """Record the payment and fulfil the order. Idempotent: a paid invoice stays as it is."""
    invoice = Invoice.unscoped.select_for_update().get(pk=invoice.pk)
    if invoice.status == Invoice.Status.PAID:
        return invoice
    if invoice.status == Invoice.Status.VOID:
        raise _refuse("invoice_void", "This invoice was cancelled; it cannot be paid.", 409)
    org = invoice.organization
    if invoice.status == Invoice.Status.DRAFT:
        issue(invoice, provider)
    now = timezone.now()
    with tenant_context(org):
        Payment.objects.create(
            organization=org,
            invoice=invoice,
            kind=Payment.Kind.PAYMENT,
            status=Payment.Status.SUCCEEDED,
            provider=provider,
            reference=reference[:120],
            method=method[:80],
            amount=invoice.total if amount is None else amount,
            currency=invoice.currency,
            recorded_by=actor,
            note=note[:300],
        )
        invoice.status = Invoice.Status.PAID
        invoice.paid_at = now
        if reference and not invoice.provider_ref:
            invoice.provider_ref = reference[:120]
        invoice.save(update_fields=["status", "paid_at", "provider_ref", "updated_at"])
        audit.record(
            organization=org,
            actor=actor,
            action="billing.invoice_paid",
            target=invoice,
            invoice=invoice.number,
            provider=provider,
        )
    if invoice.order is not None:
        fulfil(invoice.order, invoice)
    _notify_paid(invoice)
    log.info("billing.invoice_paid", org=str(org.pk), invoice=invoice.number)
    return invoice


def _notify_paid(invoice: Invoice) -> None:
    from workers.emails import send_templated_email

    from .metering import billing_recipients

    recipients = billing_recipients(invoice.organization)
    if recipients:
        send_templated_email.delay(
            "billing_payment_received",
            recipients,
            {
                "org_name": invoice.organization.name,
                "number": invoice.number,
                "total": f"{invoice.total} {invoice.currency}",
                "summary": invoice.notes,
                "billing_url": f"{settings.DASHBOARD_URL}/billing?tab=history",
            },
        )


def _advance(moment: datetime, months: int, days: int) -> datetime:
    from .metering import add_months_dt

    return add_months_dt(moment, months) + timedelta(days=days)


def fulfil(order: Order, invoice: Invoice) -> Subscription:
    """Apply a paid order. The action is decided again now, from what is in force at payment."""
    org = order.organization
    if order.status == Order.Status.FULFILLED and order.subscription is not None:
        return order.subscription
    now = timezone.now()
    paid = invoice.total
    with tenant_context(org):
        if order.kind == Order.Kind.TOPUP:
            sub = _apply_topup(order, now)
        else:
            sub = _apply_plan(order, now, paid)
        order.status = Order.Status.FULFILLED
        order.fulfilled_at = now
        order.subscription = sub
        order.save(update_fields=["status", "fulfilled_at", "subscription", "updated_at"])
    _forget_plan_cache(org.pk)
    return sub


def _apply_plan(order: Order, now: datetime, paid: Decimal) -> Subscription:
    org = order.organization
    kind = Subscription.Kind.LIVE if order.catalog == "live" else Subscription.Kind.VOD
    offer = plans.offer(order.catalog, order.plan_id, order.period)
    months, days = offer.months, offer.days
    current = (
        Subscription.objects.select_for_update()
        .filter(kind=kind, status__in=_CURRENT)
        .order_by("-starts_at")
        .first()
    )
    if current is not None and current.is_current and not current.is_trial:
        if current.plan_id == order.plan_id:
            # Renewal: extend from the current end date.
            current.expires_at = _advance(current.expires_at, months, days)
            current.amount_paid += paid
            current.billing_period = offer.period
            current.save(
                update_fields=["expires_at", "amount_paid", "billing_period", "updated_at"]
            )
            return current
        ended_reason = "changed"
    else:
        ended_reason = "converted" if current is not None and current.is_trial else "replaced"
    if current is not None:
        current.status = (
            Subscription.Status.CANCELLED if current.is_current else Subscription.Status.EXPIRED
        )
        current.ended_reason = ended_reason
        current.expires_at = min(current.expires_at, now)
        current.save(update_fields=["status", "ended_reason", "expires_at", "updated_at"])
    return Subscription.objects.create(
        organization=org,
        kind=kind,
        plan_id=order.plan_id,
        status=Subscription.Status.ACTIVE,
        starts_at=now,
        expires_at=_advance(now, months, days),
        bandwidth_gb=offer.bandwidth_gb or 0,
        storage_gb=offer.storage_gb or 0,
        max_videos=None,
        seats=offer.seats or 1,
        excluded_features=[],
        billing_period=offer.period,
        amount_paid=paid,
    )


def _apply_topup(order: Order, now: datetime) -> Subscription:
    from . import metering

    pack = plans.pack(order.pack_id)
    sub = (
        Subscription.objects.filter(kind=Subscription.Kind.VOD, status__in=_CURRENT)
        .order_by("-starts_at")
        .first()
    )
    if sub is None or not sub.is_current:
        # Paid after the plan ended: keep the money on record, staff refund or re-apply it.
        raise _refuse(
            "topup_unavailable", "The plan this top-up was for has ended. Contact support.", 409
        )
    today = metering.utc_today(now)
    if pack.kind == TopUp.Kind.BANDWIDTH:
        valid_from, valid_until = metering.month_bounds(sub, today)
    else:
        valid_from, valid_until = today, sub.expires_at.date() + timedelta(days=1)
    TopUp.objects.create(
        organization=order.organization,
        subscription=sub,
        order=order,
        kind=pack.kind,
        gb=pack.gb,
        valid_from=valid_from,
        valid_until=valid_until,
    )
    return sub


def apply_event(event: Any) -> Invoice | None:
    """Apply a ``providers.PaymentEvent`` (from a webhook or ``confirm``)."""
    invoice = Invoice.unscoped.filter(number=event.invoice_number).first()
    if invoice is None:
        return None
    if event.status == "succeeded":
        return mark_paid(
            invoice,
            provider=invoice.provider or settings.PAYMENT_PROVIDER,
            reference=event.reference,
            method=event.method,
            amount=event.amount,
        )
    if event.status == "refunded":
        payment = invoice.payments.filter(
            kind=Payment.Kind.PAYMENT, status=Payment.Status.SUCCEEDED
        ).first()
        if payment is not None:
            record_refund(payment, event.amount or payment.amount, event.reference)
    return invoice


def refund(payment: Payment, amount: Decimal | None = None, actor: User | None = None) -> Payment:
    """Refund through the provider and record it. The subscription is left for staff to adjust."""
    from .providers import get_provider

    amount = payment.amount if amount is None else amount
    provider = get_provider(payment.provider if payment.provider in ("manual", "fake") else None)
    result = provider.refund(payment, amount)
    return record_refund(payment, amount, result.reference, actor)


def record_refund(
    payment: Payment, amount: Decimal, reference: str = "", actor: User | None = None
) -> Payment:
    org = payment.organization
    with tenant_context(org):
        existing = Payment.objects.filter(
            invoice=payment.invoice, kind=Payment.Kind.REFUND, reference=reference
        ).first()
        if existing is not None and reference:
            return existing
        refund_row = Payment.objects.create(
            organization=org,
            invoice=payment.invoice,
            kind=Payment.Kind.REFUND,
            status=Payment.Status.SUCCEEDED,
            provider=payment.provider,
            reference=reference[:120],
            method=payment.method,
            amount=amount,
            currency=payment.currency,
            recorded_by=actor,
        )
        if amount >= payment.amount and payment.status == Payment.Status.SUCCEEDED:
            payment.status = Payment.Status.REFUNDED
            payment.save(update_fields=["status", "updated_at"])
        audit.record(
            organization=org,
            actor=actor,
            action="billing.refunded",
            target=payment.invoice,
            invoice=payment.invoice.number,
            amount=str(amount),
        )
    return refund_row
