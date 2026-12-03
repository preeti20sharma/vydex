from django.contrib import admin

from .models import Subscription


@admin.register(Subscription)
class SubscriptionAdmin(admin.ModelAdmin):
    list_display = ("organization", "kind", "plan_id", "status", "starts_at", "expires_at")
    list_filter = ("kind", "status", "plan_id")
    search_fields = ("organization__name", "organization__slug")
    raw_id_fields = ("organization",)
