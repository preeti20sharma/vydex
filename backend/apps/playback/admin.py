from django.contrib import admin

from apps.playback.models import PlayerProfile, QuickEmbed, WatermarkTemplate


@admin.register(PlayerProfile)
class PlayerProfileAdmin(admin.ModelAdmin):
    list_display = ("name", "organization", "is_default", "updated_at")
    search_fields = ("name", "organization__name")


@admin.register(WatermarkTemplate)
class WatermarkTemplateAdmin(admin.ModelAdmin):
    list_display = ("name", "organization", "updated_at")
    search_fields = ("name", "organization__name")


@admin.register(QuickEmbed)
class QuickEmbedAdmin(admin.ModelAdmin):
    list_display = ("label", "video", "organization", "expires_at", "last_used_at", "revoked_at")
    readonly_fields = ("video", "claims", "expires_at", "last_used_at", "created_by")
    exclude = ("token_hash",)
