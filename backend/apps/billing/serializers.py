"""Dashboard billing API shapes. Money is a JSON number in the currency of ``plans.json``."""

from __future__ import annotations

from typing import Any

from django.urls import reverse
from rest_framework import serializers

from .models import Invoice, InvoiceLine, Order, Payment, Subscription, TopUp


def money(**kwargs: Any) -> serializers.DecimalField:
    return serializers.DecimalField(
        max_digits=12, decimal_places=2, coerce_to_string=False, **kwargs
    )


USAGE_LEVELS = [("ok", "Under 80 %"), ("warning", "80 % or more"), ("exceeded", "100 % or more")]
WARNING_LEVELS = [("warning", "80 % or more"), ("exceeded", "100 % or more")]
CATALOGS = [("vod", "Video hosting"), ("live", "Live streaming")]
PERIODS = [("quarterly", "Quarterly"), ("yearly", "Yearly"), ("lite", "Lite pass")]
METER_UNITS = [("bytes", "Bytes"), ("seconds", "Seconds")]


# ----------------------------------------------------------------------------- catalog


class PeriodSerializer(serializers.Serializer[Any]):
    id = serializers.CharField()
    label = serializers.CharField()  # type: ignore[assignment]
    months = serializers.IntegerField()


class ProviderInfoSerializer(serializers.Serializer[Any]):
    name = serializers.CharField()
    label = serializers.CharField()  # type: ignore[assignment]
    instant = serializers.BooleanField(help_text="Payments complete at once (no invoice to pay).")


class UsagePolicySerializer(serializers.Serializer[Any]):
    warn_at = serializers.ListField(child=serializers.IntegerField())
    bandwidth_grace_percent = serializers.IntegerField(allow_null=True)
    summary = serializers.CharField()


class LimitRowSerializer(serializers.Serializer[Any]):
    key = serializers.CharField()
    label = serializers.CharField()  # type: ignore[assignment]
    unit = serializers.CharField()
    tooltip = serializers.CharField()


class PlanPricesSerializer(serializers.Serializer[Any]):
    quarterly = money(allow_null=True)
    yearly = money(allow_null=True)


class CatalogPlanSerializer(serializers.Serializer[Any]):
    id = serializers.CharField()
    name = serializers.CharField()
    tagline = serializers.CharField()
    highlighted = serializers.BooleanField()
    prices = PlanPricesSerializer()
    limits = serializers.DictField(child=serializers.IntegerField(allow_null=True))
    overage = serializers.DictField(child=money(allow_null=True))
    current = serializers.BooleanField(help_text="The organization's plan in force.")


class LitePlanSerializer(serializers.Serializer[Any]):
    id = serializers.CharField()
    name = serializers.CharField()
    tagline = serializers.CharField()
    price = money()
    days = serializers.IntegerField()
    limits = serializers.DictField(child=serializers.IntegerField(allow_null=True))
    note = serializers.CharField()
    available = serializers.BooleanField(help_text="Only without a paid plan in force.")


class CatalogSectionSerializer(serializers.Serializer[Any]):
    title = serializers.CharField()
    limits = LimitRowSerializer(many=True)
    plans = CatalogPlanSerializer(many=True)
    lite = LitePlanSerializer(allow_null=True)


class TopUpPackSerializer(serializers.Serializer[Any]):
    id = serializers.CharField()
    kind = serializers.ChoiceField(choices=TopUp.Kind.choices)
    gb = serializers.IntegerField()
    price = money(allow_null=True, help_text="For your current plan; null when unavailable.")
    description = serializers.CharField()
    available = serializers.BooleanField()
    reason = serializers.CharField(allow_blank=True)


class TopUpCatalogSerializer(serializers.Serializer[Any]):
    summary = serializers.CharField()
    packs = TopUpPackSerializer(many=True)


class CatalogSerializer(serializers.Serializer[Any]):
    currency = serializers.CharField()
    periods = PeriodSerializer(many=True)
    provider = ProviderInfoSerializer()
    usage_policy = UsagePolicySerializer()
    vod = CatalogSectionSerializer()
    live = CatalogSectionSerializer()
    topups = TopUpCatalogSerializer()


# ----------------------------------------------------------------------------- subscriptions


class MeterSerializer(serializers.Serializer[Any]):
    key = serializers.CharField()
    label = serializers.CharField()  # type: ignore[assignment]
    unit = serializers.ChoiceField(choices=METER_UNITS)
    used = serializers.IntegerField()
    limit = serializers.IntegerField(allow_null=True)
    included = serializers.IntegerField(allow_null=True)
    topup = serializers.IntegerField()
    percent = serializers.FloatField(allow_null=True)
    level = serializers.ChoiceField(choices=USAGE_LEVELS)
    projected = serializers.IntegerField(allow_null=True)
    period_start = serializers.DateField(allow_null=True)
    period_end = serializers.DateField(allow_null=True, help_text="First day of the next month.")


class OverageLineSerializer(serializers.Serializer[Any]):
    key = serializers.CharField()
    label = serializers.CharField()  # type: ignore[assignment]
    over = serializers.DecimalField(max_digits=14, decimal_places=2, coerce_to_string=False)
    projected_over = serializers.DecimalField(
        max_digits=14, decimal_places=2, coerce_to_string=False
    )
    rate = serializers.DecimalField(
        max_digits=10, decimal_places=4, coerce_to_string=False, allow_null=True
    )
    amount = money(allow_null=True)
    projected_amount = money(allow_null=True)


class OverageSerializer(serializers.Serializer[Any]):
    currency = serializers.CharField()
    amount = money()
    projected_amount = money()
    note = serializers.CharField()
    lines = OverageLineSerializer(many=True)


class ActiveTopUpSerializer(serializers.ModelSerializer[TopUp]):
    class Meta:
        model = TopUp
        fields = ("id", "kind", "gb", "valid_from", "valid_until")
        read_only_fields = fields


class BillingSubscriptionSerializer(serializers.Serializer[Any]):
    id = serializers.IntegerField()
    kind = serializers.ChoiceField(choices=Subscription.Kind.choices)
    plan_id = serializers.CharField()
    plan_name = serializers.CharField()
    status = serializers.ChoiceField(choices=Subscription.Status.choices)
    is_trial = serializers.BooleanField()
    is_current = serializers.BooleanField()
    starts_at = serializers.DateTimeField()
    expires_at = serializers.DateTimeField()
    days_left = serializers.IntegerField()
    billing_period = serializers.CharField(allow_blank=True)
    seats = serializers.IntegerField()
    meters = MeterSerializer(many=True)
    overage = OverageSerializer(allow_null=True)
    topups = ActiveTopUpSerializer(many=True)


class UsageWarningSerializer(serializers.Serializer[Any]):
    metric = serializers.CharField()
    threshold = serializers.IntegerField()
    level = serializers.ChoiceField(choices=WARNING_LEVELS)
    message = serializers.CharField()


class SeatsSerializer(serializers.Serializer[Any]):
    used = serializers.IntegerField()
    limit = serializers.IntegerField(allow_null=True)


class BillingSummarySerializer(serializers.Serializer[Any]):
    currency = serializers.CharField()
    subscriptions = BillingSubscriptionSerializer(many=True)
    warnings = UsageWarningSerializer(many=True)
    seats = SeatsSerializer()
    open_invoices = serializers.IntegerField()


class UsageDaySerializer(serializers.Serializer[Any]):
    date = serializers.DateField()
    bandwidth_bytes = serializers.IntegerField()
    storage_bytes = serializers.IntegerField()


# ----------------------------------------------------------------------------- orders


class OrderRequestSerializer(serializers.Serializer[Any]):
    type = serializers.ChoiceField(choices=Order.Kind.choices, default=Order.Kind.PLAN)
    catalog = serializers.ChoiceField(choices=CATALOGS, default="vod")
    plan_id = serializers.CharField(required=False, allow_blank=True, max_length=40)
    period = serializers.ChoiceField(choices=PERIODS, required=False)
    pack_id = serializers.CharField(required=False, allow_blank=True, max_length=40)

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        if attrs.get("type", Order.Kind.PLAN) == Order.Kind.PLAN:
            if not attrs.get("plan_id"):
                raise serializers.ValidationError({"plan_id": ["Choose a plan."]})
            if not attrs.get("period"):
                raise serializers.ValidationError({"period": ["Choose a billing period."]})
        elif not attrs.get("pack_id"):
            raise serializers.ValidationError({"pack_id": ["Choose a top-up pack."]})
        return attrs


class QuoteLineSerializer(serializers.Serializer[Any]):
    kind = serializers.CharField()
    description = serializers.CharField()
    quantity = serializers.DecimalField(max_digits=10, decimal_places=2, coerce_to_string=False)
    unit_price = money()
    amount = money()


class QuoteSerializer(serializers.Serializer[Any]):
    kind = serializers.ChoiceField(choices=Order.Kind.choices)
    action = serializers.ChoiceField(choices=Order.Action.choices)
    catalog = serializers.CharField()
    plan_id = serializers.CharField(allow_blank=True)
    plan_name = serializers.CharField(allow_blank=True)
    period = serializers.CharField(allow_blank=True)
    pack_id = serializers.CharField(allow_blank=True)
    currency = serializers.CharField()
    summary = serializers.CharField()
    lines = QuoteLineSerializer(many=True)
    subtotal = money()
    tax_label = serializers.CharField()
    tax = money()
    total = money()


class OrderSerializer(serializers.ModelSerializer[Order]):
    class Meta:
        model = Order
        fields = (
            "id",
            "kind",
            "action",
            "status",
            "catalog",
            "plan_id",
            "period",
            "pack_id",
            "created_at",
            "fulfilled_at",
        )
        read_only_fields = fields


class InvoiceLineSerializer(serializers.ModelSerializer[InvoiceLine]):
    quantity = serializers.DecimalField(
        max_digits=10, decimal_places=2, coerce_to_string=False, read_only=True
    )
    unit_price = money(read_only=True)
    amount = money(read_only=True)

    class Meta:
        model = InvoiceLine
        fields = ("id", "kind", "description", "quantity", "unit_price", "amount")
        read_only_fields = fields


class InvoicePaymentSerializer(serializers.ModelSerializer[Payment]):
    amount = money(read_only=True)

    class Meta:
        model = Payment
        fields = ("id", "kind", "status", "amount", "currency", "method", "reference", "created_at")
        read_only_fields = fields


class InvoiceSerializer(serializers.ModelSerializer[Invoice]):
    subtotal = money(read_only=True)
    tax = money(read_only=True)
    total = money(read_only=True)
    description = serializers.SerializerMethodField()
    action = serializers.SerializerMethodField()
    print_url = serializers.SerializerMethodField()

    class Meta:
        model = Invoice
        fields: tuple[str, ...] = (
            "id",
            "number",
            "status",
            "currency",
            "subtotal",
            "tax",
            "total",
            "description",
            "action",
            "issued_at",
            "due_at",
            "paid_at",
            "voided_at",
            "provider",
            "print_url",
        )
        read_only_fields = fields

    def get_description(self, obj: Invoice) -> str:
        line = next(iter(obj.lines.all()), None)
        return line.description if line else (obj.notes or "")

    def get_action(self, obj: Invoice) -> str | None:
        return obj.order.action if obj.order_id and obj.order else None

    def get_print_url(self, obj: Invoice) -> str:
        return reverse("app:billing-invoice-print", kwargs={"pk": obj.pk})


class InvoiceDetailSerializer(InvoiceSerializer):
    tax_rate = serializers.DecimalField(
        max_digits=6, decimal_places=3, coerce_to_string=False, read_only=True
    )
    lines = InvoiceLineSerializer(many=True, read_only=True)
    payments = InvoicePaymentSerializer(many=True, read_only=True)
    order = OrderSerializer(read_only=True, allow_null=True)
    instructions = serializers.SerializerMethodField()

    class Meta(InvoiceSerializer.Meta):
        fields = (
            *InvoiceSerializer.Meta.fields,
            "tax_label",
            "tax_rate",
            "bill_to_name",
            "bill_to_email",
            "notes",
            "lines",
            "payments",
            "order",
            "instructions",
        )
        read_only_fields = fields

    def get_instructions(self, obj: Invoice) -> list[str]:
        """How to pay an open invoice, from its payment provider."""
        from .providers import ProviderError, get_provider

        if obj.status != Invoice.Status.OPEN:
            return []
        try:
            provider = get_provider(obj.provider or None)
        except ProviderError:
            return []
        if provider.instant:
            return []
        return list(provider.create_checkout(obj).instructions)


class CheckoutSerializer(serializers.Serializer[Any]):
    status = serializers.ChoiceField(
        choices=[
            ("awaiting_payment", "awaiting_payment"),
            ("paid", "paid"),
            ("redirect", "redirect"),
        ]
    )
    instructions = serializers.ListField(child=serializers.CharField())
    redirect_url = serializers.CharField(allow_blank=True)


class OrderResultSerializer(serializers.Serializer[Any]):
    order = OrderSerializer()
    invoice = InvoiceDetailSerializer()
    checkout = CheckoutSerializer()


class MarkPaidSerializer(serializers.Serializer[Any]):
    reference = serializers.CharField(required=False, allow_blank=True, max_length=120)
    note = serializers.CharField(required=False, allow_blank=True, max_length=300)


# ----------------------------------------------------------------------------- transactions


class TransactionSerializer(serializers.ModelSerializer[Payment]):
    amount = money(read_only=True)
    invoice_id = serializers.IntegerField(source="invoice.id", read_only=True)
    invoice_number = serializers.CharField(source="invoice.number", read_only=True)
    description = serializers.SerializerMethodField()

    class Meta:
        model = Payment
        fields = (
            "id",
            "kind",
            "status",
            "amount",
            "currency",
            "provider",
            "method",
            "reference",
            "invoice_id",
            "invoice_number",
            "description",
            "created_at",
        )
        read_only_fields = fields

    def get_description(self, obj: Payment) -> str:
        line = next(iter(obj.invoice.lines.all()), None)
        return line.description if line else ""


class PaymentMethodDetailSerializer(serializers.Serializer[Any]):
    label = serializers.CharField(allow_blank=True)  # type: ignore[assignment]
    value = serializers.CharField()


class PaymentMethodSerializer(serializers.Serializer[Any]):
    kind = serializers.CharField()
    label = serializers.CharField()  # type: ignore[assignment]
    details = PaymentMethodDetailSerializer(many=True)
    instructions = serializers.CharField(allow_blank=True)
    is_default = serializers.BooleanField()


class PaymentMethodsSerializer(serializers.Serializer[Any]):
    provider = ProviderInfoSerializer()
    methods = PaymentMethodSerializer(many=True)
    note = serializers.CharField()
