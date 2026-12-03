from django.contrib import admin

from apps.developers.models import ApiKey


@admin.register(ApiKey)
class ApiKeyAdmin(admin.ModelAdmin[ApiKey]):
    list_display = ("name", "prefix", "level", "organization", "last_used_at", "revoked_at")
    list_filter = ("level",)
    search_fields = ("name", "prefix", "organization__name")
    readonly_fields = ("prefix", "last_used_at", "created_at")
    exclude = ("key_hash",)
