from django.contrib import admin

from apps.analytics.models import (
    BandwidthDaily,
    BlockedEntity,
    PiracyFinding,
    PiracySettings,
    SecuritySettings,
    ViewerAction,
    WatchTimeRule,
)


@admin.register(PiracyFinding)
class PiracyFindingAdmin(admin.ModelAdmin):
    list_display = ("rule", "viewer", "ip", "country", "weight", "blocked", "occurred_at")
    list_filter = ("rule", "blocked")
    search_fields = ("viewer", "ip", "organization__name")
    readonly_fields = [f.name for f in PiracyFinding._meta.fields]


@admin.register(BlockedEntity)
class BlockedEntityAdmin(admin.ModelAdmin):
    list_display = ("type", "value", "source", "organization", "expires_at", "unblocked_at")
    list_filter = ("type", "source")
    search_fields = ("value", "organization__name")


@admin.register(ViewerAction)
class ViewerActionAdmin(admin.ModelAdmin):
    list_display = ("kind", "viewer", "organization", "automatic", "created_at")
    list_filter = ("kind",)


@admin.register(WatchTimeRule)
class WatchTimeRuleAdmin(admin.ModelAdmin):
    list_display = ("name", "organization", "allowed_seconds", "window_days", "auto_block")


@admin.register(PiracySettings)
class PiracySettingsAdmin(admin.ModelAdmin):
    list_display = ("organization", "auto_block", "concurrent_limit", "updated_at")


@admin.register(SecuritySettings)
class SecuritySettingsAdmin(admin.ModelAdmin):
    list_display = ("organization", "override_whitelists", "country_mode", "ip_mode")
    exclude = ("fairplay_certificate",)


@admin.register(BandwidthDaily)
class BandwidthDailyAdmin(admin.ModelAdmin):
    list_display = ("organization", "day", "bytes")
    list_filter = ("day",)
