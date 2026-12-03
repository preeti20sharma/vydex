from django.contrib import admin

from .models import ContentKey


@admin.register(ContentKey)
class ContentKeyAdmin(admin.ModelAdmin):
    """Read-only: keys are created by the packager and never shown unwrapped."""

    list_display = ("kid", "package", "version", "video", "organization", "wrapping", "created_at")
    list_filter = ("package", "wrapping")
    search_fields = ("kid", "video__public_id")
    exclude = ("encrypted_key",)
    readonly_fields = ("organization", "video", "version", "package", "kid", "wrapping", "iv")

    def has_add_permission(self, request: object) -> bool:
        return False

    def has_change_permission(self, request: object, obj: object = None) -> bool:
        return False
