from __future__ import annotations

from typing import Any

from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from apps.videos.models import Chapter, Subtitle

from . import otp, theme
from .models import PlayerProfile, Policy, QuickEmbed, WatermarkTemplate
from .services import ClaimInput

# ----------------------------------------------------------------------------- public API


class OtpRequestSerializer(serializers.Serializer):
    """Body of ``POST /v1/videos/{id}/otp``. Field names follow the common OTP API shape."""

    ttl = serializers.IntegerField(
        required=False,
        min_value=otp.MIN_TTL,
        max_value=otp.MAX_DYNAMIC_TTL,
        help_text="Seconds the OTP can start playback for. Default 300.",
    )
    annotate = serializers.JSONField(
        required=False, help_text="Watermark layers, as a JSON string or a list."
    )
    watermarkTemplateId = serializers.IntegerField(required=False)
    whitelisthref = serializers.JSONField(
        required=False, help_text="Domains that may embed the video: 'a.com,*.b.com' or a list."
    )
    ipGeo = serializers.JSONField(
        required=False, help_text='{"allow": ["IN"], "block": [], "except": [IPs], "ips": [IPs]}'
    )
    userId = serializers.CharField(required=False, allow_blank=True, max_length=128)
    name = serializers.CharField(required=False, allow_blank=True, max_length=100)
    email = serializers.CharField(required=False, allow_blank=True, max_length=254)
    player = serializers.CharField(
        required=False, allow_blank=True, max_length=20, help_text="Player profile id."
    )
    policyId = serializers.CharField(required=False, allow_blank=True, max_length=64)
    offline = serializers.JSONField(
        required=False,
        help_text=(
            '{"allowed": true, "rentalSeconds": 86400} lets your app download the video for '
            "offline playback (3600 to 31536000 seconds, default 7 days). Needs a DRM provider "
            "with persistent licenses, a plan with offline downloads and a DRM-packaged video; "
            "otherwise it is refused with offline_unavailable."
        ),
    )

    def claim_input(self) -> ClaimInput:
        d = self.validated_data
        return ClaimInput(
            watermark=d.get("annotate"),
            watermark_template_id=d.get("watermarkTemplateId"),
            domains=d.get("whitelisthref"),
            ip_geo=d.get("ipGeo"),
            user_id=d.get("userId", ""),
            name=d.get("name", ""),
            email=d.get("email", ""),
            player=d.get("player"),
            policy_id=d.get("policyId"),
            offline=d.get("offline"),
        )


class OtpResponseSerializer(serializers.Serializer):
    otp = serializers.CharField()
    playbackInfo = serializers.CharField()


class SessionRequestSerializer(serializers.Serializer):
    otp = serializers.CharField(max_length=512)
    playbackInfo = serializers.CharField(max_length=4096)
    ancestorOrigins = serializers.ListField(
        child=serializers.CharField(max_length=2000, allow_blank=True),
        required=False,
        max_length=20,
    )
    referrer = serializers.CharField(required=False, allow_blank=True, max_length=2000)
    player = serializers.CharField(required=False, allow_blank=True, max_length=20)


class SessionLiveDvrSerializer(serializers.Serializer):
    enabled = serializers.BooleanField()
    window = serializers.IntegerField(help_text="Seconds viewers can rewind")


class SessionLiveSerializer(serializers.Serializer):
    streamId = serializers.CharField()
    status = serializers.CharField(help_text="live while the encoder publishes")
    startedAt = serializers.DateTimeField(allow_null=True)
    latencyMode = serializers.ChoiceField(choices=["low", "normal"])
    segmentSeconds = serializers.IntegerField()
    dvr = SessionLiveDvrSerializer()


class SessionChatSerializer(serializers.Serializer):
    mode = serializers.ChoiceField(choices=["anonymous", "authenticated", "off"])
    url = serializers.CharField(
        allow_null=True, help_text="WebSocket URL with the chat token; null when chat is off"
    )
    token = serializers.CharField(allow_null=True)
    canSend = serializers.BooleanField()
    needsName = serializers.BooleanField(help_text="Anonymous mode: pick a display name first")
    name = serializers.CharField(allow_null=True, help_text="Display name, when already known")
    slowMode = serializers.IntegerField(help_text="Seconds between a viewer's messages")
    maxLength = serializers.IntegerField()


class SessionOfflineSerializer(serializers.Serializer):
    allowed = serializers.BooleanField(help_text="The app may ask for a persistent license")
    rentalSeconds = serializers.IntegerField(help_text="0 unless allowed")


class SessionDrmLicenseUrlsSerializer(serializers.Serializer):
    widevine = serializers.CharField(required=False)
    playready = serializers.CharField(required=False)
    fairplay = serializers.CharField(required=False)


class SessionDrmSerializer(serializers.Serializer):
    provider = serializers.CharField(allow_null=True, help_text="null on the Encrypted tier")
    systems = serializers.ListField(
        child=serializers.ChoiceField(choices=["widevine", "playready", "fairplay"]),
        help_text="DRM systems this session may use; empty means Encrypted (AES-128/ClearKey)",
    )
    licenseUrls = SessionDrmLicenseUrlsSerializer(
        help_text="POST the CDM's challenge here with Authorization: Bearer <sessionToken>"
    )
    fairplayCertificateUrl = serializers.CharField(allow_null=True)
    offline = SessionOfflineSerializer()


class SessionResponseSerializer(serializers.Serializer):
    sessionToken = serializers.CharField()
    expiresAt = serializers.DateTimeField()
    video = serializers.DictField()
    sources = serializers.DictField()
    license = serializers.DictField()
    poster = serializers.CharField(allow_null=True)
    captions = serializers.ListField(child=serializers.DictField())
    chapters = serializers.ListField(child=serializers.DictField())
    watermark = serializers.ListField(child=serializers.DictField())
    theme = serializers.DictField()
    drm = SessionDrmSerializer()
    encryption = serializers.CharField(
        help_text='"Encrypted" (AES-128/ClearKey) or "DRM (Widevine, PlayReady, FairPlay)"'
    )
    isLive = serializers.BooleanField(help_text="True for a live stream's session")
    live = SessionLiveSerializer(allow_null=True, help_text="Live streams only")
    dvrWindow = serializers.IntegerField(
        allow_null=True, help_text="Seconds of DVR (0 when DVR is off); null for videos"
    )
    chat = SessionChatSerializer(allow_null=True, help_text="Live streams only")


# ----------------------------------------------------------------------------- dashboard


class RulesInputMixin(serializers.Serializer):
    """The OTP options the dashboard can set (Quick embed and preview)."""

    domains = serializers.CharField(required=False, allow_blank=True, max_length=5000)
    ip_geo = serializers.JSONField(required=False)
    watermark = serializers.JSONField(required=False)
    watermark_template_id = serializers.IntegerField(required=False, allow_null=True)
    player = serializers.IntegerField(required=False, allow_null=True)

    def claim_input(self) -> ClaimInput:
        d = self.validated_data
        return ClaimInput(
            watermark=d.get("watermark"),
            watermark_template_id=d.get("watermark_template_id"),
            domains=d.get("domains"),
            ip_geo=d.get("ip_geo"),
            player=d.get("player"),
        )


class PreviewRequestSerializer(RulesInputMixin):
    pass


class PreviewResponseSerializer(serializers.Serializer):
    otp = serializers.CharField()
    playback_info = serializers.CharField()
    player_url = serializers.CharField()


class QuickEmbedSerializer(serializers.ModelSerializer[QuickEmbed]):
    created_by = serializers.SerializerMethodField()
    domains = serializers.SerializerMethodField()
    ip_geo = serializers.SerializerMethodField()
    has_watermark = serializers.SerializerMethodField()
    is_active = serializers.SerializerMethodField()

    class Meta:
        model = QuickEmbed
        fields = (
            "id",
            "label",
            "created_by",
            "created_at",
            "expires_at",
            "last_used_at",
            "revoked_at",
            "domains",
            "ip_geo",
            "has_watermark",
            "is_active",
        )
        read_only_fields = fields

    def get_created_by(self, embed: QuickEmbed) -> str | None:
        user = embed.created_by
        return (user.full_name or user.email) if user else None

    def get_domains(self, embed: QuickEmbed) -> list[str]:
        return list(embed.claims.get("domains") or [])

    @extend_schema_field(OpenApiTypes.OBJECT)
    def get_ip_geo(self, embed: QuickEmbed) -> dict[str, Any]:
        return dict(embed.claims.get("ipGeo") or {})

    def get_has_watermark(self, embed: QuickEmbed) -> bool:
        return bool(embed.claims.get("watermark"))

    def get_is_active(self, embed: QuickEmbed) -> bool:
        from django.utils import timezone

        return embed.revoked_at is None and embed.expires_at > timezone.now()


class CreateQuickEmbedSerializer(RulesInputMixin):
    # "label" shadows Field.label in the DRF stubs; it is the API field name here.
    label = serializers.CharField(  # type: ignore[assignment]
        required=False, allow_blank=True, max_length=80
    )
    days = serializers.IntegerField(
        required=False,
        default=otp.QUICK_EMBED_DEFAULT_DAYS,
        min_value=1,
        max_value=otp.QUICK_EMBED_MAX_DAYS,
    )


class CreatedQuickEmbedSerializer(serializers.Serializer):
    embed = QuickEmbedSerializer()
    otp = serializers.CharField(help_text="Shown once.")
    playback_info = serializers.CharField()
    player_url = serializers.CharField()


class PlayerProfileSerializer(serializers.ModelSerializer[PlayerProfile]):
    theme = serializers.SerializerMethodField(help_text="Every option, with defaults filled in.")

    class Meta:
        model = PlayerProfile
        fields = ("id", "name", "is_default", "options", "theme", "created_at", "updated_at")
        read_only_fields = fields

    @extend_schema_field(OpenApiTypes.OBJECT)
    def get_theme(self, profile: PlayerProfile) -> dict[str, Any]:
        return theme.normalize(profile.options)


class SavePlayerProfileSerializer(serializers.Serializer):
    name = serializers.CharField(required=False, max_length=80)
    options = serializers.JSONField(required=False)
    is_default = serializers.BooleanField(required=False)


class PlayerDefaultsSerializer(serializers.Serializer):
    theme = serializers.DictField()


class WatermarkTemplateSerializer(serializers.ModelSerializer[WatermarkTemplate]):
    class Meta:
        model = WatermarkTemplate
        fields = ("id", "name", "layers", "created_at", "updated_at")
        read_only_fields = fields


class SaveWatermarkTemplateSerializer(serializers.Serializer):
    name = serializers.CharField(required=False, max_length=80)
    layers = serializers.JSONField(required=False)


class ChapterSerializer(serializers.ModelSerializer[Chapter]):
    start = serializers.FloatField(min_value=0)
    title = serializers.CharField(max_length=100)

    class Meta:
        model = Chapter
        fields = ("start", "title")


class ChaptersSerializer(serializers.Serializer):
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


class CueSerializer(serializers.Serializer):
    start = serializers.FloatField(min_value=0)
    end = serializers.FloatField(min_value=0)
    text = serializers.CharField(max_length=500)


class SubtitleDetailSerializer(SubtitleSerializer):
    cues = CueSerializer(many=True, read_only=True)

    class Meta(SubtitleSerializer.Meta):
        fields = (*SubtitleSerializer.Meta.fields, "cues")
        read_only_fields = fields


class CreateSubtitleSerializer(serializers.Serializer):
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


class UpdateSubtitleSerializer(serializers.Serializer):
    language = serializers.CharField(required=False, max_length=35)
    # "label" shadows Field.label in the DRF stubs; it is the API field name here.
    label = serializers.CharField(  # type: ignore[assignment]
        required=False, allow_blank=True, max_length=60
    )
    enabled = serializers.BooleanField(required=False)
    is_default = serializers.BooleanField(required=False)
    cues = CueSerializer(many=True, required=False)


class GenerateSubtitleSerializer(serializers.Serializer):
    language = serializers.CharField(
        required=False, default="auto", max_length=35, help_text="A language code, or auto."
    )
    # "label" shadows Field.label in the DRF stubs; it is the API field name here.
    label = serializers.CharField(  # type: ignore[assignment]
        required=False, allow_blank=True, max_length=60
    )


# ----------------------------------------------------------------------------- policies


class OfflineSerializer(serializers.Serializer):
    allowed = serializers.BooleanField(
        help_text="Offline downloads; needs a DRM provider with persistent licenses"
    )
    rentalSeconds = serializers.IntegerField(
        required=False, help_text="How long a download plays, from the first offline license"
    )


class PolicySerializer(serializers.ModelSerializer[Policy]):
    """Dashboard shape (snake_case)."""

    watermark_template = serializers.IntegerField(
        source="watermark_template_id", allow_null=True, read_only=True
    )
    player = serializers.IntegerField(source="player_id", allow_null=True, read_only=True)
    domains = serializers.ListField(child=serializers.CharField(), read_only=True)
    ip_geo = serializers.DictField(
        child=serializers.ListField(child=serializers.CharField()), read_only=True
    )
    watermark = serializers.ListField(child=serializers.DictField(), read_only=True)
    offline = OfflineSerializer(read_only=True)

    class Meta:
        model = Policy
        fields = (
            "id",
            "name",
            "description",
            "ttl",
            "domains",
            "ip_geo",
            "watermark",
            "watermark_template",
            "player",
            "offline",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields


class SavePolicySerializer(serializers.Serializer):
    """Dashboard create and PATCH. Fields left out are unchanged."""

    name = serializers.CharField(required=False, max_length=80)
    description = serializers.CharField(required=False, allow_blank=True, max_length=300)
    ttl = serializers.IntegerField(
        required=False,
        allow_null=True,
        min_value=otp.MIN_TTL,
        max_value=otp.MAX_DYNAMIC_TTL,
        help_text="OTP lifetime in seconds; null uses the OTP default",
    )
    domains = serializers.JSONField(
        required=False, help_text="'a.com, *.b.com' or a list; empty for any site"
    )
    ip_geo = serializers.JSONField(
        required=False, help_text='{"allow": ["IN"], "block": [], "except": [IPs], "ips": [IPs]}'
    )
    watermark = serializers.JSONField(required=False, help_text="Watermark layers")
    watermark_template = serializers.IntegerField(required=False, allow_null=True)
    player = serializers.IntegerField(required=False, allow_null=True)
    offline = serializers.JSONField(
        required=False, help_text='{"allowed": true, "rentalSeconds": 86400} or {"allowed": false}'
    )

    def service_data(self) -> dict[str, Any]:
        renames = {"watermark_template": "watermark_template_id", "player": "player_id"}
        return {renames.get(k, k): v for k, v in self.validated_data.items()}


class ApiPolicySerializer(serializers.Serializer):
    """Public API shape: the OTP API's field names, so a policy reads like an OTP request."""

    id = serializers.IntegerField()
    name = serializers.CharField()
    description = serializers.CharField()
    ttl = serializers.IntegerField(allow_null=True)
    whitelisthref = serializers.ListField(child=serializers.CharField(), source="domains")
    ipGeo = serializers.DictField(
        child=serializers.ListField(child=serializers.CharField()), source="ip_geo"
    )
    annotate = serializers.ListField(
        child=serializers.DictField(), source="watermark", help_text="Watermark layers"
    )
    watermarkTemplateId = serializers.IntegerField(source="watermark_template_id", allow_null=True)
    player = serializers.IntegerField(source="player_id", allow_null=True)
    offline = OfflineSerializer()
    createdAt = serializers.DateTimeField(source="created_at")
    updatedAt = serializers.DateTimeField(source="updated_at")


class ApiSavePolicySerializer(serializers.Serializer):
    """Create needs ``name``; update changes only the fields sent."""

    name = serializers.CharField(required=False, max_length=80)
    description = serializers.CharField(required=False, allow_blank=True, max_length=300)
    ttl = serializers.IntegerField(
        required=False, allow_null=True, min_value=otp.MIN_TTL, max_value=otp.MAX_DYNAMIC_TTL
    )
    whitelisthref = serializers.JSONField(
        required=False, help_text="Domains: 'a.com,*.b.com' or a list"
    )
    ipGeo = serializers.JSONField(required=False)
    annotate = serializers.JSONField(
        required=False, help_text="Watermark layers, as a JSON string or a list"
    )
    watermarkTemplateId = serializers.IntegerField(required=False, allow_null=True)
    player = serializers.IntegerField(required=False, allow_null=True)
    offline = serializers.JSONField(required=False)

    def service_data(self) -> dict[str, Any]:
        renames = {
            "whitelisthref": "domains",
            "ipGeo": "ip_geo",
            "annotate": "watermark",
            "watermarkTemplateId": "watermark_template_id",
            "player": "player_id",
        }
        return {renames.get(k, k): v for k, v in self.validated_data.items()}
