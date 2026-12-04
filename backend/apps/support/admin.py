from __future__ import annotations

from typing import Any

from django.contrib import admin
from django.http import HttpRequest

from apps.core.tenancy import tenant_context

from . import services
from .models import AffiliateApplication, ContactRequest, Ticket, TicketMessage


@admin.register(ContactRequest)
class ContactRequestAdmin(admin.ModelAdmin):
    list_display = ("created_at", "topic", "name", "email", "company", "handled")
    list_filter = ("topic", "handled", "created_at")
    search_fields = ("name", "email", "company", "message")
    list_editable = ("handled",)
    readonly_fields = ("created_at", "updated_at", "ip_address", "user_agent", "page")


@admin.register(AffiliateApplication)
class AffiliateApplicationAdmin(admin.ModelAdmin):
    list_display = ("created_at", "name", "email", "website", "audience_size", "status")
    list_filter = ("status", "audience_size")
    search_fields = ("name", "email", "website")
    readonly_fields = ("created_at", "updated_at", "ip_address", "page")


class TicketMessageInline(admin.StackedInline):
    model = TicketMessage
    extra = 1
    fields = ("body", "is_staff", "author", "created_at")
    readonly_fields = ("is_staff", "author", "created_at")
    verbose_name = "message"
    verbose_name_plural = "Conversation (add a message to reply; the requester is emailed)"


@admin.register(Ticket)
class TicketAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "subject",
        "organization",
        "category",
        "priority",
        "status",
        "last_activity_at",
    )
    list_filter = ("status", "priority", "category")
    search_fields = ("subject", "requester_email", "organization__name")
    raw_id_fields = ("organization", "requester")
    readonly_fields = ("created_at", "last_activity_at")
    inlines = (TicketMessageInline,)

    def save_model(self, request: HttpRequest, obj: Ticket, form: Any, change: bool) -> None:
        # The admin's own active organization must not block saving another tenant's ticket.
        with tenant_context(obj.organization):
            super().save_model(request, obj, form, change)

    def save_formset(self, request: HttpRequest, form: Any, formset: Any, change: bool) -> None:
        if formset.model is not TicketMessage:
            super().save_formset(request, form, formset, change)
            return
        new = [m for m in formset.save(commit=False) if m.pk is None]
        for obj in formset.deleted_objects:
            obj.delete()
        for changed in formset.changed_objects:
            changed[0].save()
        for message in new:
            if message.body.strip():
                services.reply(
                    form.instance,
                    request.user,  # type: ignore[arg-type]
                    message.body,
                    staff=True,
                )
