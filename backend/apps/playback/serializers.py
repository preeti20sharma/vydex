from __future__ import annotations

from typing import Any

from rest_framework import serializers

from apps.videos.models import Chapter, Subtitle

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
        required=False,
        help_text="Watermark layers, as a list or a JSON string. Left out, the viewer's email, name "
        "or userId moves over the video. Send [] for no watermark.",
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


class RegisteredSitesSerializer(serializers.Serializer[Any]):
    domains = serializers.ListField(
        child=serializers.CharField(max_length=300, allow_blank=True),
        max_length=100,
        help_text="Hosts such as example.com or *.example.com. Empty lets videos play anywhere.",
    )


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
        help_text="Comma-separated sites that may show the video. Empty allows any registered site.",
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


class ChapterSerializer(serializers.ModelSerializer[Chapter]):
    start = serializers.FloatField(min_value=0)
    title = serializers.CharField(max_length=100)

    class Meta:
        model = Chapter
        fields = ("start", "title")


class ChaptersSerializer(serializers.Serializer[Any]):
    chapters = ChapterSerializer(many=True)


class SubtitleSerializer(serializers.ModelSerializer[Subtitle]):
    cue_count = serializers.SerializerMethodField()

    class Meta:
        model = Subtitle
        fields: tuple[str, ...] = (
            "id",
            "language",
            "label",
            "source",
            "status",
            "error_message",
            "original_filename",
            "is_default",
            "enabled",
            "cue_count",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields

    def get_cue_count(self, subtitle: Subtitle) -> int:
        return len(subtitle.cues or [])


class CueSerializer(serializers.Serializer[Any]):
    start = serializers.FloatField(min_value=0)
    end = serializers.FloatField(min_value=0)
    text = serializers.CharField(max_length=500)


class SubtitleDetailSerializer(SubtitleSerializer):
    cues = CueSerializer(many=True, read_only=True)

    class Meta(SubtitleSerializer.Meta):
        fields = (*SubtitleSerializer.Meta.fields, "cues")
        read_only_fields = fields


class CreateSubtitleSerializer(serializers.Serializer[Any]):
    """Multipart with ``file`` (SRT or WebVTT), or JSON with ``cues`` written by hand."""

    language = serializers.CharField(max_length=35)
    # "label" shadows Field.label in the DRF stubs; it is the API field name here.
    label = serializers.CharField(  # type: ignore[assignment]
        required=False, allow_blank=True, max_length=60
    )
    file = serializers.FileField(required=False)
    cues = CueSerializer(many=True, required=False)

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        if "file" not in attrs and "cues" not in attrs:
            raise serializers.ValidationError("Send a caption file or a list of cues.")
        return attrs


class UpdateSubtitleSerializer(serializers.Serializer[Any]):
    language = serializers.CharField(required=False, max_length=35)
    # "label" shadows Field.label in the DRF stubs; it is the API field name here.
    label = serializers.CharField(  # type: ignore[assignment]
        required=False, allow_blank=True, max_length=60
    )
    enabled = serializers.BooleanField(required=False)
    is_default = serializers.BooleanField(required=False)
    cues = CueSerializer(many=True, required=False)
