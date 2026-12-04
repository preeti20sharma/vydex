"""Billing: subscriptions, orders, invoices, payments, top-ups, metered usage and usage notices.

Phase 3 creates the free trial at signup. Phase 9 adds paid plans: an ``Order`` raises an
``Invoice``; paying it (``services.mark_paid``) activates or extends a ``Subscription`` or adds a
``TopUp``. ``UsageDaily`` is filled by the hourly rollup, and ``UsageNotice`` records each usage
warning and expiry reminder so it is sent once. ``plan_id`` names a plan in ``plans.json``.

Money is stored as ``Decimal`` in the currency of ``plans.json``. No card data is ever stored:
payment providers keep that, and ``Payment.method`` holds only the label they report.
"""

from __future__ import annotations

from datetime import datetime
from decimal import Decimal

from django.conf import settings
from django.db import models
from django.utils import timezone

from apps.core.models import TenantModel, TimeStampedModel

ZERO = Decimal("0.00")


class Subscription(TenantModel):
    class Kind(models.TextChoices):
        VOD = "vod", "Video hosting"
        LIVE = "live", "Live streaming"

    class Status(models.TextChoices):
        TRIALING = "trialing", "Trial"
        ACTIVE = "active", "Active"
        EXPIRED = "expired", "Expired"
        CANCELLED = "cancelled", "Cancelled"

    kind = models.CharField(max_length=8, choices=Kind.choices, default=Kind.VOD)
    plan_id = models.CharField(max_length=40, help_text="Plan id in plans.json, or 'trial'.")
    status = models.CharField(max_length=12, choices=Status.choices)
    starts_at = models.DateTimeField()
    expires_at = models.DateTimeField()
    bandwidth_gb = models.PositiveIntegerField(help_text="Bandwidth per month of the plan.")
    storage_gb = models.PositiveIntegerField()
    max_videos = models.PositiveIntegerField(null=True, blank=True, help_text="Empty: no limit.")
    seats = models.PositiveIntegerField()
    excluded_features = models.JSONField(
        default=list,
        blank=True,
        help_text='Feature keys this subscription leaves out, e.g. ["fairplay"].',
    )
    billing_period = models.CharField(
        max_length=12, blank=True, help_text="quarterly, yearly or lite; empty for the trial."
    )
    amount_paid = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=ZERO,
        help_text="Paid for this subscription so far (upgrade credit is prorated).",
    )
    ended_reason = models.CharField(max_length=40, blank=True)

    class Meta:
        ordering = ("-starts_at",)
        indexes = [models.Index(fields=["status", "expires_at"])]
        constraints = [
            # One current subscription per organization and kind.
            models.UniqueConstraint(
                fields=["organization", "kind"],
                condition=models.Q(status__in=["trialing", "active"]),
                name="uniq_current_subscription",
            )
        ]

    def __str__(self) -> str:
        return f"{self.plan_id} ({self.status}) until {self.expires_at:%Y-%m-%d}"

    @property
    def is_current(self) -> bool:
        return self.status in {self.Status.TRIALING, self.Status.ACTIVE} and not self.has_lapsed()

    @property
    def is_trial(self) -> bool:
        return self.status == self.Status.TRIALING or self.plan_id == "trial"

    def has_lapsed(self, now: datetime | None = None) -> bool:
        return self.expires_at <= (now or timezone.now())

    def days_left(self, now: datetime | None = None) -> int:
        delta = self.expires_at - (now or timezone.now())
        return max(0, delta.days + (1 if delta.seconds else 0))


class Order(TenantModel):
    """Something a customer asked to buy. Paying its invoice fulfils it."""

    class Kind(models.TextChoices):
        PLAN = "plan", "Plan"
        TOPUP = "topup", "Top-up pack"

    class Action(models.TextChoices):
        NEW = "new", "New subscription"
        RENEWAL = "renewal", "Renewal"
        UPGRADE = "upgrade", "Plan change"
        TOPUP = "topup", "Top-up"

    class Status(models.TextChoices):
        PENDING = "pending", "Awaiting payment"
        FULFILLED = "fulfilled", "Fulfilled"
        CANCELLED = "cancelled", "Cancelled"

    kind = models.CharField(max_length=8, choices=Kind.choices)
    action = models.CharField(max_length=10, choices=Action.choices)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.PENDING)
    catalog = models.CharField(max_length=8, blank=True, help_text="vod or live")
    plan_id = models.CharField(max_length=40, blank=True)
    period = models.CharField(max_length=12, blank=True)
    pack_id = models.CharField(max_length=40, blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    subscription = models.ForeignKey(
        Subscription,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="orders",
        help_text="The subscription this order created, extended or topped up.",
    )
    fulfilled_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ("-created_at",)

    def __str__(self) -> str:
        what = self.plan_id if self.kind == self.Kind.PLAN else self.pack_id
        return f"{self.get_action_display()}: {what} ({self.status})"


class Invoice(TenantModel):
    class Status(models.TextChoices):
        DRAFT = "draft", "Draft"
        OPEN = "open", "Awaiting payment"
        PAID = "paid", "Paid"
        VOID = "void", "Void"

    order = models.OneToOneField(
        Order, null=True, blank=True, on_delete=models.SET_NULL, related_name="invoice"
    )
    number = models.CharField(
        max_length=32, blank=True, help_text="Assigned when the invoice is issued."
    )
    status = models.CharField(max_length=8, choices=Status.choices, default=Status.DRAFT)
    currency = models.CharField(max_length=3)
    subtotal = models.DecimalField(max_digits=12, decimal_places=2, default=ZERO)
    tax_label = models.CharField(max_length=40, blank=True)
    tax_rate = models.DecimalField(
        max_digits=6, decimal_places=3, default=Decimal("0"), help_text="Percent."
    )
    tax = models.DecimalField(max_digits=12, decimal_places=2, default=ZERO)
    total = models.DecimalField(max_digits=12, decimal_places=2, default=ZERO)
    bill_to_name = models.CharField(max_length=200, blank=True)
    bill_to_email = models.EmailField(blank=True)
    issued_at = models.DateTimeField(null=True, blank=True)
    due_at = models.DateTimeField(null=True, blank=True)
    paid_at = models.DateTimeField(null=True, blank=True)
    voided_at = models.DateTimeField(null=True, blank=True)
    provider = models.CharField(max_length=20, blank=True)
    provider_ref = models.CharField(max_length=120, blank=True)
    notes = models.TextField(blank=True)

    class Meta:
        ordering = ("-created_at",)
        constraints = [
            models.UniqueConstraint(
                fields=["number"], condition=~models.Q(number=""), name="uniq_invoice_number"
            )
        ]

    def __str__(self) -> str:
        return self.number or f"Draft invoice {self.pk}"


class InvoiceLine(TimeStampedModel):
    """One line of an invoice. Lines belong to their invoice's organization."""

    class Kind(models.TextChoices):
        PLAN = "plan", "Plan"
        TOPUP = "topup", "Top-up"
        CREDIT = "credit", "Credit"
        OTHER = "other", "Other"

    invoice = models.ForeignKey(Invoice, on_delete=models.CASCADE, related_name="lines")
    kind = models.CharField(max_length=8, choices=Kind.choices, default=Kind.OTHER)
    description = models.CharField(max_length=300)
    quantity = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal("1"))
    unit_price = models.DecimalField(max_digits=12, decimal_places=2)
    amount = models.DecimalField(max_digits=12, decimal_places=2)

    class Meta:
        ordering = ("id",)

    def __str__(self) -> str:
        return f"{self.description}: {self.amount}"


class InvoiceCounter(models.Model):
    """The last invoice number used in a year (numbers run without gaps per year)."""

    year = models.PositiveIntegerField(primary_key=True)
    last = models.PositiveIntegerField(default=0)

    def __str__(self) -> str:
        return f"{self.year}: {self.last}"


class Payment(TenantModel):
    """A transaction: money received for an invoice, or returned (refund)."""

    class Kind(models.TextChoices):
        PAYMENT = "payment", "Payment"
        REFUND = "refund", "Refund"

    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        SUCCEEDED = "succeeded", "Succeeded"
        FAILED = "failed", "Failed"
        REFUNDED = "refunded", "Refunded"

    invoice = models.ForeignKey(Invoice, on_delete=models.PROTECT, related_name="payments")
    kind = models.CharField(max_length=8, choices=Kind.choices, default=Kind.PAYMENT)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.SUCCEEDED)
    provider = models.CharField(max_length=20)
    reference = models.CharField(max_length=120, blank=True)
    method = models.CharField(
        max_length=80, blank=True, help_text="As the provider reports it, e.g. 'Bank transfer'."
    )
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    currency = models.CharField(max_length=3)
    recorded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    note = models.CharField(max_length=300, blank=True)

    class Meta:
        ordering = ("-created_at",)

    def __str__(self) -> str:
        return f"{self.get_kind_display()} {self.amount} {self.currency} ({self.status})"


class TopUp(TenantModel):
    """Extra allowance from a paid pack: bandwidth for one month, or storage until the plan ends."""

    class Kind(models.TextChoices):
        BANDWIDTH = "bandwidth", "Bandwidth"
        STORAGE = "storage", "Storage"

    subscription = models.ForeignKey(Subscription, on_delete=models.CASCADE, related_name="topups")
    order = models.OneToOneField(
        Order, null=True, blank=True, on_delete=models.SET_NULL, related_name="topup"
    )
    kind = models.CharField(max_length=10, choices=Kind.choices)
    gb = models.PositiveIntegerField()
    valid_from = models.DateField()
    valid_until = models.DateField(help_text="First day it no longer counts.")

    class Meta:
        ordering = ("-valid_from",)

    def __str__(self) -> str:
        return f"{self.gb} GB {self.kind} {self.valid_from} to {self.valid_until}"


class UsageDaily(TenantModel):
    """Metered usage per organization and UTC day: bandwidth delivered, storage held."""

    date = models.DateField()
    bandwidth_bytes = models.PositiveBigIntegerField(default=0)
    storage_bytes = models.PositiveBigIntegerField(default=0)

    class Meta:
        ordering = ("-date",)
        constraints = [
            models.UniqueConstraint(fields=["organization", "date"], name="uniq_usage_day")
        ]

    def __str__(self) -> str:
        return f"{self.date}: {self.bandwidth_bytes} B delivered, {self.storage_bytes} B stored"


class UsageNotice(TenantModel):
    """A usage warning or expiry reminder that was raised, so each is sent once per period.

    ``kind`` is ``bandwidth_80``, ``storage_100``, ``expiry_7`` and so on. ``period_key`` names
    the period it belongs to (the subscription and its month, or its end date). Usage notices
    of the current month also drive the dashboard banner.
    """

    subscription = models.ForeignKey(
        Subscription, null=True, blank=True, on_delete=models.CASCADE, related_name="notices"
    )
    kind = models.CharField(max_length=20)
    period_key = models.CharField(max_length=60)
    recipients = models.JSONField(default=list, blank=True)

    class Meta:
        ordering = ("-created_at",)
        constraints = [
            models.UniqueConstraint(
                fields=["organization", "kind", "period_key"], name="uniq_usage_notice"
            )
        ]

    def __str__(self) -> str:
        return f"{self.kind} ({self.period_key})"
