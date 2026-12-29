from __future__ import annotations

from typing import Any

from rest_framework import serializers

from .models import QuickEmbed
from .otp import QUICK_EMBED_DEFAULT_DAYS, QUICK_EMBED_MAX_DAYS


class OtpRequestSerializer(serializers.Serializer[Any]):
    """Body of ``POST /v1/videos/{id}/otp``. Every field is optional."""

    ttl = serializers.IntegerField(
        required=False, min_value=30, max_value=7 * 24 * 3600, help_text="Seconds until it expires"
    )
    userId = serializers.CharField(required=False, allow_blank=True, max_length=128)
    name = serializers.CharField(required=False, allow_blank=True, max_length=100)
    email = serializers.CharField(required=False, allow_blank=True, max_length=254)
    annotate = serializers.JSONField(
        required=False, help_text="Watermark layers, as a list or a JSON string"
    )
    watermarkTemplateId = serializers.IntegerField(required=False, allow_null=True)
    whitelisthref = serializers.JSONField(
        required=False, help_text="Allowed domains: a comma-separated string or a list"
    )
    ipGeo = serializers.JSONField(
        required=False, help_text="{allow, block: [countries], except, ips: [addresses]}"
    )
    player = serializers.IntegerField(
        required=False, allow_null=True, help_text="Player profile id"
    )
    policyId = serializers.CharField(required=False, allow_blank=True, allow_null=True)
    offline = serializers.JSONField(required=False)


class OtpSerializer(serializers.Serializer[Any]):
    otp = serializers.CharField()
    playbackInfo = serializers.CharField()


class SessionRequestSerializer(serializers.Serializer[Any]):
    otp = serializers.CharField(max_length=512)
    playbackInfo = serializers.CharField(max_length=4096)
    ancestorOrigins = serializers.ListField(
        child=serializers.CharField(max_length=2048, allow_blank=True),
        required=False,
        max_length=20,
    )
    referrer = serializers.CharField(required=False, allow_blank=True, max_length=4096)
    player = serializers.CharField(required=False, allow_blank=True, max_length=20)


class PreviewSerializer(serializers.Serializer[Any]):
    otp = serializers.CharField()
    playback_info = serializers.CharField()
    player_url = serializers.CharField()


class QuickEmbedSerializer(serializers.ModelSerializer[QuickEmbed]):
    domains = serializers.SerializerMethodField()
    watermark = serializers.SerializerMethodField(help_text="Text of the first watermark layer")
    created_by = serializers.SerializerMethodField()

    class Meta:
        model = QuickEmbed
        fields = (
            "id",
            "label",
            "domains",
            "watermark",
            "created_by",
            "created_at",
            "expires_at",
            "last_used_at",
        )
        read_only_fields = fields

    def get_domains(self, embed: QuickEmbed) -> list[str]:
        return list(embed.claims.get("domains") or [])

    def get_watermark(self, embed: QuickEmbed) -> str:
        layers = embed.claims.get("watermark") or []
        return str(layers[0]["text"]) if layers else ""

    def get_created_by(self, embed: QuickEmbed) -> str | None:
        user = embed.created_by
        return (user.full_name or user.email) if user else None


class CreateQuickEmbedSerializer(serializers.Serializer[Any]):
    label = serializers.CharField(  # type: ignore[assignment]
        required=False, allow_blank=True, max_length=80, default=""
    )
    days = serializers.IntegerField(
        required=False,
        min_value=1,
        max_value=QUICK_EMBED_MAX_DAYS,
        default=QUICK_EMBED_DEFAULT_DAYS,
    )
    domains = serializers.CharField(
        required=False,
        allow_blank=True,
        max_length=10_000,
        default="",
        help_text="Comma-separated sites that may show the video. Empty allows any site.",
    )
    watermark = serializers.CharField(
        required=False,
        allow_blank=True,
        max_length=200,
        default="",
        help_text="Moving text over the video. May use {ip} and {date}.",
    )


class CreatedQuickEmbedSerializer(serializers.Serializer[Any]):
    embed = QuickEmbedSerializer()
    player_url = serializers.CharField(help_text="Shown once: only a hash of its token is kept.")
