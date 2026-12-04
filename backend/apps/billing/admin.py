from __future__ import annotations

from typing import Any

from django.contrib import admin, messages
from django.db.models import QuerySet
from django.http import HttpRequest

from apps.core.exceptions import ServiceError
from apps.core.tenancy import tenant_context

from . import services
from .models import (
    Invoice,
    InvoiceLine,
    Order,
    Payment,
    Subscription,
    TopUp,
    UsageDaily,
    UsageNotice,
)


class TenantAdmin(admin.ModelAdmin):
    """Saves a row inside its own organization's scope (the admin's active one may differ)."""

    def save_model(self, request: HttpRequest, obj: Any, form: Any, change: bool) -> None:
        with tenant_context(obj.organization if obj.organization_id else None):
            super().save_model(request, obj, form, change)


@admin.register(Subscription)
class SubscriptionAdmin(TenantAdmin):
    list_display = (
        "organization",
        "kind",
        "plan_id",
        "status",
        "billing_period",
        "starts_at",
        "expires_at",
    )
    list_filter = ("kind", "status", "plan_id")
    search_fields = ("organization__name", "organization__slug")
    raw_id_fields = ("organization",)


class InvoiceLineInline(admin.TabularInline):
    model = InvoiceLine
    extra = 0
    fields = ("kind", "description", "quantity", "unit_price", "amount")


class PaymentInline(admin.TabularInline):
    model = Payment
    extra = 0
    can_delete = False
    fields = ("kind", "status", "amount", "currency", "provider", "method", "reference", "note")
    readonly_fields = fields

    def has_add_permission(self, request: HttpRequest, obj: Any = None) -> bool:
        return False


@admin.register(Invoice)
class InvoiceAdmin(TenantAdmin):
    list_display = (
        "number",
        "organization",
        "status",
        "total",
        "currency",
        "provider",
        "issued_at",
        "paid_at",
    )
    list_filter = ("status", "provider")
    search_fields = ("number", "organization__name", "bill_to_email", "provider_ref")
    raw_id_fields = ("organization", "order")
    readonly_fields = ("number", "issued_at", "paid_at", "voided_at", "created_at")
    inlines = (InvoiceLineInline, PaymentInline)
    actions = ("mark_paid", "void")

    @admin.action(description="Mark selected invoices paid (activates their orders)")
    def mark_paid(self, request: HttpRequest, queryset: QuerySet[Invoice]) -> None:
        done = 0
        for invoice in queryset:
            try:
                services.mark_paid(
                    invoice,
                    provider=invoice.provider or "manual",
                    method="Bank transfer",
                    actor=request.user,  # type: ignore[arg-type]
                    note="Marked paid in the admin",
                )
                done += 1
            except ServiceError as exc:
                self.message_user(request, f"{invoice}: {exc.detail}", messages.ERROR)
        if done:
            self.message_user(request, f"{done} invoice(s) marked paid.", messages.SUCCESS)

    @admin.action(description="Void selected unpaid invoices")
    def void(self, request: HttpRequest, queryset: QuerySet[Invoice]) -> None:
        for invoice in queryset:
            try:
                services.void_invoice(invoice, request.user)  # type: ignore[arg-type]
            except ServiceError as exc:
                self.message_user(request, f"{invoice}: {exc.detail}", messages.ERROR)


@admin.register(Order)
class OrderAdmin(TenantAdmin):
    list_display = ("id", "organization", "kind", "action", "plan_id", "pack_id", "status")
    list_filter = ("kind", "action", "status")
    search_fields = ("organization__name",)
    raw_id_fields = ("organization", "created_by", "subscription")


@admin.register(Payment)
class PaymentAdmin(admin.ModelAdmin):
    list_display = ("created_at", "organization", "kind", "status", "amount", "currency", "method")
    list_filter = ("kind", "status", "provider")
    search_fields = ("organization__name", "reference", "invoice__number")
    raw_id_fields = ("organization", "invoice", "recorded_by")
    actions = ("refund",)

    @admin.action(description="Refund selected payments in full")
    def refund(self, request: HttpRequest, queryset: QuerySet[Payment]) -> None:
        for payment in queryset.filter(kind=Payment.Kind.PAYMENT, status=Payment.Status.SUCCEEDED):
            services.refund(payment, actor=request.user)  # type: ignore[arg-type]
        self.message_user(
            request,
            "Refunds recorded. Adjust the subscription by hand if the refund ends it.",
            messages.SUCCESS,
        )


@admin.register(TopUp)
class TopUpAdmin(TenantAdmin):
    list_display = ("organization", "kind", "gb", "valid_from", "valid_until")
    list_filter = ("kind",)
    raw_id_fields = ("organization", "subscription", "order")


@admin.register(UsageDaily)
class UsageDailyAdmin(admin.ModelAdmin):
    list_display = ("organization", "date", "bandwidth_bytes", "storage_bytes")
    list_filter = ("date",)
    search_fields = ("organization__name",)
    raw_id_fields = ("organization",)


@admin.register(UsageNotice)
class UsageNoticeAdmin(admin.ModelAdmin):
    list_display = ("created_at", "organization", "kind", "period_key")
    list_filter = ("kind",)
    search_fields = ("organization__name",)
    raw_id_fields = ("organization", "subscription")
