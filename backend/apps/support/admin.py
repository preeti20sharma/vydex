from django.contrib import admin

from .models import AffiliateApplication, ContactRequest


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
