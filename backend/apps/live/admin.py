from django.contrib import admin

from .models import ChatMessage, ChatMute, LiveSession, LiveStream, Poll


@admin.register(LiveStream)
class LiveStreamAdmin(admin.ModelAdmin):
    list_display = ("public_id", "title", "status", "organization", "is_sample", "created_at")
    list_filter = ("status", "latency_mode", "chat_mode", "is_sample")
    search_fields = ("public_id", "title", "organization__name")
    exclude = ("key_hash",)
    readonly_fields = ("public_id", "key_hint", "key_rotated_at", "started_at", "ended_at")


@admin.register(LiveSession)
class LiveSessionAdmin(admin.ModelAdmin):
    list_display = (
        "pk",
        "stream",
        "status",
        "started_at",
        "ended_at",
        "end_reason",
        "peak_viewers",
        "recording_status",
    )
    list_filter = ("status", "recording_status", "end_reason")
    search_fields = ("stream__public_id", "stream__title")
    readonly_fields = [f.name for f in LiveSession._meta.fields]


@admin.register(ChatMessage)
class ChatMessageAdmin(admin.ModelAdmin):
    list_display = ("stream", "author_name", "role", "text", "created_at", "deleted_at")
    list_filter = ("role",)
    search_fields = ("stream__public_id", "author_name", "text")


@admin.register(ChatMute)
class ChatMuteAdmin(admin.ModelAdmin):
    list_display = ("stream", "author_name", "author_key", "until", "created_at")


@admin.register(Poll)
class PollAdmin(admin.ModelAdmin):
    list_display = ("stream", "kind", "question", "status", "revealed", "created_at")
    list_filter = ("kind", "status")
