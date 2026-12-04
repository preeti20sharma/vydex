"""Serializers for heartbeats, analytics tabs, the piracy tracker and security settings.

Response serializers describe the JSON for the OpenAPI schema (and the typed dashboard client);
the views build plain dicts.
"""

from __future__ import annotations

from typing import Any

from drf_spectacular.utils import extend_schema_field, inline_serializer
from rest_framework import serializers

from apps.playback import rules

from . import piracy
from .models import BlockedEntity, ListMode, PiracySettings, Priority, WatchTimeRule

HEARTBEAT_EVENTS = ("start", "heartbeat", "pause", "seek", "ended", "error")

# ============================================================================= heartbeat (player)


class RenditionSerializer(serializers.Serializer):
    height = serializers.IntegerField(min_value=0, max_value=8640, required=False, default=0)
    bitrate = serializers.IntegerField(
        min_value=0, max_value=200_000_000, required=False, default=0, help_text="Bits per second"
    )


class PlayerErrorSerializer(serializers.Serializer):
    code = serializers.CharField(max_length=64, required=False, allow_blank=True, default="")
    message = serializers.CharField(max_length=300, required=False, allow_blank=True, default="")


class ClientSignalsSerializer(serializers.Serializer):
    webdriver = serializers.BooleanField(required=False, default=False)
    headless = serializers.BooleanField(required=False, default=False)
    devtools = serializers.BooleanField(required=False, default=False)
    encryptedMedia = serializers.BooleanField(
        required=False,
        allow_null=True,
        default=None,
        help_text="false when navigator.requestMediaKeySystemAccess is missing or fails",
    )
    visibility = serializers.ChoiceField(
        choices=["visible", "hidden"], required=False, default="visible"
    )


class HeartbeatSerializer(serializers.Serializer):
    sessionToken = serializers.CharField(
        max_length=100, help_text="From POST /v1/playback/session (or send Authorization: Bearer)"
    )
    event = serializers.ChoiceField(choices=HEARTBEAT_EVENTS)
    position = serializers.FloatField(min_value=0, max_value=86400 * 2, help_text="Seconds")
    watchedSeconds = serializers.FloatField(
        min_value=0,
        max_value=600,
        required=False,
        default=0,
        help_text="Seconds actually played since the previous heartbeat (capped server-side)",
    )
    rendition = RenditionSerializer(required=False)
    bufferSeconds = serializers.FloatField(min_value=0, max_value=3600, required=False, default=0)
    droppedFrames = serializers.IntegerField(
        min_value=0, max_value=10_000_000, required=False, default=0
    )
    error = PlayerErrorSerializer(required=False, allow_null=True)
    signals = ClientSignalsSerializer(required=False)
    isLive = serializers.BooleanField(
        required=False,
        default=False,
        help_text="Sent by the player for live streams. Informational: the session token "
        "decides whether a session is live; live sessions feed the stream's viewer count.",
    )


class HeartbeatStopSerializer(serializers.Serializer):
    code = serializers.CharField()
    message = serializers.CharField()


class HeartbeatResponseSerializer(serializers.Serializer):
    interval = serializers.IntegerField(help_text="Seconds until the next heartbeat")
    stop = HeartbeatStopSerializer(
        allow_null=True, help_text="Set when playback must stop: the session has ended."
    )


class IntegritySerializer(serializers.Serializer):
    sessionToken = serializers.CharField(
        max_length=100,
        required=False,
        help_text="From POST /v1/playback/session (or send Authorization: Bearer)",
    )
    platform = serializers.ChoiceField(
        choices=["android", "ios"],
        help_text="android: a Play Integrity token; ios: an App Attest assertion",
    )
    token = serializers.CharField(max_length=16384, help_text="The platform's verdict token")
    appId = serializers.CharField(
        max_length=255, required=False, allow_blank=True, help_text="Package name or bundle id"
    )


class IntegrityResponseSerializer(serializers.Serializer):
    verdict = serializers.ChoiceField(
        choices=["unverified", "verified", "failed"],
        help_text="Always unverified in stub mode",
    )
    mode = serializers.CharField(help_text="APP_INTEGRITY_MODE")
    provider = serializers.ChoiceField(choices=["play_integrity", "app_attest"])
    message = serializers.CharField()


# ============================================================================= analytics tabs


class RangeSerializer(serializers.Serializer):
    start = serializers.DateField()
    end = serializers.DateField()
    clamped = serializers.BooleanField(
        help_text="The start was moved forward to the plan's analytics retention"
    )


class RequiredPlanSerializer(serializers.Serializer):
    id = serializers.CharField()
    name = serializers.CharField()


def envelope(name: str, data: serializers.Serializer) -> Any:
    """``{gated, feature, required_plan, data | sample}``: ``data`` when the plan includes the
    tab, else ``sample`` (made-up data of the same shape)."""
    return inline_serializer(
        name,
        fields={
            "gated": serializers.BooleanField(),
            "feature": serializers.CharField(allow_null=True),
            "required_plan": RequiredPlanSerializer(allow_null=True),
            "data": data.__class__(required=False),
            "sample": data.__class__(required=False),
        },
    )


class OverviewTotalsSerializer(serializers.Serializer):
    views = serializers.IntegerField()
    viewers = serializers.IntegerField()
    watch_hours = serializers.FloatField()
    bandwidth_bytes = serializers.IntegerField()
    storage_bytes = serializers.IntegerField()
    blocked = serializers.IntegerField(help_text="Piracy attempts blocked")


class OverviewPointSerializer(serializers.Serializer):
    date = serializers.DateField()
    views = serializers.IntegerField()
    watch_hours = serializers.FloatField()
    bandwidth_bytes = serializers.IntegerField()
    blocked = serializers.IntegerField()


class OverviewSerializer(serializers.Serializer):
    range = RangeSerializer()
    empty = serializers.BooleanField(help_text="No events yet: show sample charts")
    totals = OverviewTotalsSerializer()
    series = OverviewPointSerializer(many=True)


class BandwidthRowSerializer(serializers.Serializer):
    date = serializers.DateField()
    bandwidth_bytes = serializers.IntegerField()
    storage_bytes = serializers.IntegerField()
    views = serializers.IntegerField()


class BandwidthTotalsSerializer(serializers.Serializer):
    bandwidth_bytes = serializers.IntegerField()
    storage_bytes = serializers.IntegerField(help_text="Now")
    views = serializers.IntegerField()


class BandwidthSerializer(serializers.Serializer):
    range = RangeSerializer()
    totals = BandwidthTotalsSerializer()
    rows = BandwidthRowSerializer(many=True)


class VideoStatsSerializer(serializers.Serializer):
    views = serializers.IntegerField()
    viewers = serializers.IntegerField()
    watch_seconds = serializers.IntegerField()
    avg_watch_seconds = serializers.FloatField()
    completions = serializers.IntegerField()
    completion_rate = serializers.FloatField(help_text="0 to 1")
    bandwidth_bytes = serializers.IntegerField()


class VideoUsageRowSerializer(VideoStatsSerializer):
    video_id = serializers.CharField()
    title = serializers.CharField()
    folder = serializers.CharField(allow_null=True)
    duration = serializers.FloatField(allow_null=True)


class VideoUsageSerializer(serializers.Serializer):
    range = RangeSerializer()
    rows = VideoUsageRowSerializer(many=True)


class ViewsTotalsSerializer(serializers.Serializer):
    views = serializers.IntegerField()
    viewers = serializers.IntegerField()
    watch_seconds = serializers.IntegerField()
    completions = serializers.IntegerField()


class ViewsPointSerializer(ViewsTotalsSerializer):
    date = serializers.DateField()


class ViewsSerializer(serializers.Serializer):
    range = RangeSerializer()
    totals = ViewsTotalsSerializer()
    series = ViewsPointSerializer(many=True)


class VideoRefSerializer(serializers.Serializer):
    id = serializers.CharField()
    title = serializers.CharField()
    duration = serializers.FloatField(allow_null=True)


class VideoPointSerializer(serializers.Serializer):
    date = serializers.DateField()
    views = serializers.IntegerField()
    watch_seconds = serializers.IntegerField()
    completions = serializers.IntegerField()


class HeatmapBucketSerializer(serializers.Serializer):
    start = serializers.IntegerField(help_text="First second of the 5-second bucket")
    views = serializers.IntegerField(help_text="Heartbeats played in the bucket")


class VideoAnalyticsSerializer(serializers.Serializer):
    range = RangeSerializer()
    video = VideoRefSerializer()
    totals = VideoStatsSerializer()
    series = VideoPointSerializer(many=True)
    heatmap = HeatmapBucketSerializer(many=True)


class WatchTimeRowSerializer(serializers.Serializer):
    user_id = serializers.CharField()
    views = serializers.IntegerField()
    videos = serializers.IntegerField()
    watch_seconds = serializers.IntegerField()
    last_seen = serializers.DateTimeField()


class WatchTimeSerializer(serializers.Serializer):
    range = RangeSerializer()
    rows = WatchTimeRowSerializer(many=True)


class BreakdownRowSerializer(serializers.Serializer):
    key = serializers.CharField()
    views = serializers.IntegerField()
    watch_seconds = serializers.IntegerField()
    share = serializers.FloatField(help_text="Share of views, 0 to 1")


class DevicesSerializer(serializers.Serializer):
    range = RangeSerializer()
    devices = BreakdownRowSerializer(many=True)
    browsers = BreakdownRowSerializer(many=True)
    os = BreakdownRowSerializer(many=True)
    countries = BreakdownRowSerializer(many=True)


class BlockedReasonSerializer(serializers.Serializer):
    reason = serializers.CharField()
    label = serializers.CharField()  # type: ignore[assignment]
    count = serializers.IntegerField()


class CountPointSerializer(serializers.Serializer):
    date = serializers.DateField()
    count = serializers.IntegerField()


class BlockedSerializer(serializers.Serializer):
    range = RangeSerializer()
    total = serializers.IntegerField()
    reasons = BlockedReasonSerializer(many=True)
    series = CountPointSerializer(many=True)


# ============================================================================= piracy tracker


class PiracySummarySerializer(serializers.Serializer):
    range = RangeSerializer()
    total_attempts = serializers.IntegerField(help_text="Findings in the period")
    blocked_sessions = serializers.IntegerField()
    confirmed_piracy = serializers.IntegerField(help_text="Viewers at high priority or blocked")
    flagged_viewers = serializers.IntegerField()
    active_blocks = serializers.IntegerField()
    by_priority = serializers.DictField(child=serializers.IntegerField())
    by_rule = serializers.DictField(child=serializers.IntegerField())


class PiracyViewerSerializer(serializers.Serializer):
    viewer = serializers.CharField(help_text="The userId, or ip:<address> for anonymous viewers")
    user_id = serializers.CharField()
    ip = serializers.CharField(help_text="Latest IP address")
    blocked_sessions = serializers.IntegerField()
    findings = serializers.IntegerField()
    top_reason = serializers.CharField()
    top_reason_label = serializers.CharField()
    reasons = serializers.DictField(child=serializers.IntegerField())
    score = serializers.IntegerField()
    priority = serializers.ChoiceField(choices=Priority.choices)
    countries = serializers.ListField(child=serializers.CharField())
    ip_count = serializers.IntegerField()
    last_seen = serializers.DateTimeField()
    blocked = serializers.BooleanField()
    warned = serializers.BooleanField()


class PiracyViewersSerializer(serializers.Serializer):
    range = RangeSerializer()
    count = serializers.IntegerField()
    page = serializers.IntegerField()
    limit = serializers.IntegerField()
    rows = PiracyViewerSerializer(many=True)


class BlockedEntitySerializer(serializers.ModelSerializer):
    created_by = serializers.SerializerMethodField()
    active = serializers.SerializerMethodField()

    class Meta:
        model = BlockedEntity
        fields = (
            "id",
            "type",
            "value",
            "reason",
            "source",
            "expires_at",
            "created_at",
            "created_by",
            "unblocked_at",
            "active",
        )

    @extend_schema_field(serializers.CharField(allow_null=True))
    def get_created_by(self, obj: BlockedEntity) -> str | None:
        return obj.created_by.display_name if obj.created_by else None

    def get_active(self, obj: BlockedEntity) -> bool:
        from django.utils import timezone

        return obj.unblocked_at is None and (
            obj.expires_at is None or obj.expires_at > timezone.now()
        )


class TimelineItemSerializer(serializers.Serializer):
    at = serializers.DateTimeField()
    kind = serializers.ChoiceField(choices=["finding", "session", "action"])
    code = serializers.CharField(help_text="Rule, session_started, or warn/block/unblock")
    label = serializers.CharField()  # type: ignore[assignment]
    session_id = serializers.CharField()
    video_id = serializers.CharField()
    video_title = serializers.CharField()
    ip = serializers.CharField()
    country = serializers.CharField()
    device_fingerprint = serializers.CharField()
    user_agent = serializers.CharField()
    device = serializers.CharField(help_text="Device, browser and OS (sessions)")
    weight = serializers.IntegerField(help_text="Finding weight, or the session's severity")
    blocked = serializers.BooleanField()
    detail = serializers.JSONField()
    actor = serializers.CharField()


class TimelineSerializer(serializers.Serializer):
    range = RangeSerializer()
    viewer = serializers.CharField()
    user_id = serializers.CharField()
    score = serializers.IntegerField()
    priority = serializers.ChoiceField(choices=Priority.choices)
    reasons = serializers.DictField(child=serializers.IntegerField())
    blocks = BlockedEntitySerializer(many=True)
    items = TimelineItemSerializer(many=True)


class CreateBlockSerializer(serializers.Serializer):
    type = serializers.ChoiceField(choices=BlockedEntity.Type.choices)
    value = serializers.CharField(max_length=128)
    reason = serializers.CharField(max_length=300, required=False, allow_blank=True, default="")
    hours = serializers.IntegerField(
        min_value=1, max_value=24 * 365, required=False, allow_null=True, default=None,
        help_text="Empty: until unblocked",
    )  # fmt: skip


class WarnSerializer(serializers.Serializer):
    viewer = serializers.CharField(max_length=140, help_text="userId, or ip:<address>")
    note = serializers.CharField(max_length=300, required=False, allow_blank=True, default="")


class ViewerActionSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    kind = serializers.CharField()
    viewer = serializers.CharField()
    note = serializers.CharField()
    created_at = serializers.DateTimeField()


class RuleInfoSerializer(serializers.Serializer):
    code = serializers.CharField()
    label = serializers.CharField()  # type: ignore[assignment]
    description = serializers.CharField()
    default_weight = serializers.IntegerField()
    weight = serializers.IntegerField()


class PiracySettingsSerializer(serializers.ModelSerializer):
    weights = serializers.DictField(
        child=serializers.IntegerField(min_value=0, max_value=1000),
        required=False,
        help_text="Overrides per rule; rules left out use their default weight",
    )
    rules = serializers.SerializerMethodField()

    class Meta:
        model = PiracySettings
        fields = (
            "low_threshold",
            "medium_threshold",
            "high_threshold",
            "weights",
            "sharing_sessions",
            "sharing_ips",
            "sharing_countries",
            "license_failures",
            "auto_block",
            "auto_block_priority",
            "auto_block_ip",
            "auto_block_hours",
            "concurrent_limit",
            "rules",
        )
        extra_kwargs = {
            "low_threshold": {"min_value": 1, "max_value": 100_000},
            "medium_threshold": {"min_value": 1, "max_value": 100_000},
            "high_threshold": {"min_value": 1, "max_value": 100_000},
            "sharing_sessions": {"min_value": 1, "max_value": 100},
            "sharing_ips": {"min_value": 1, "max_value": 1000},
            "sharing_countries": {"min_value": 1, "max_value": 250},
            "license_failures": {"min_value": 1, "max_value": 1000},
            "auto_block_hours": {"min_value": 0, "max_value": 24 * 365},
            "concurrent_limit": {"min_value": 1, "max_value": 100},
        }

    @extend_schema_field(RuleInfoSerializer(many=True))
    def get_rules(self, obj: PiracySettings) -> list[dict[str, Any]]:
        weights = obj.weights or {}
        return [
            {
                "code": code,
                "label": rule.label,
                "description": rule.description,
                "default_weight": rule.weight,
                "weight": int(weights.get(code, rule.weight)),
            }
            for code, rule in piracy.RULES.items()
        ]

    def validate_weights(self, value: dict[str, int]) -> dict[str, int]:
        unknown = sorted(set(value) - set(piracy.RULES))
        if unknown:
            raise serializers.ValidationError(f"Unknown rule: {unknown[0]}.")
        return value


class RuleFolderSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    name = serializers.CharField()
    path = serializers.ListField(child=serializers.CharField())


class WatchTimeRuleSerializer(serializers.ModelSerializer):
    folder = serializers.SerializerMethodField()
    flagged_viewers = serializers.SerializerMethodField()

    class Meta:
        model = WatchTimeRule
        fields = (
            "id",
            "name",
            "folder",
            "allowed_seconds",
            "window_days",
            "auto_block",
            "enabled",
            "flagged_viewers",
            "created_at",
            "updated_at",
        )

    @extend_schema_field(RuleFolderSerializer)
    def get_folder(self, obj: WatchTimeRule) -> dict[str, Any]:
        folder = obj.folder
        return {"id": folder.pk, "name": folder.name, "path": [f.name for f in folder.path()]}

    def get_flagged_viewers(self, obj: WatchTimeRule) -> int:
        flagged: dict[int, int] = self.context.get("flagged", {})
        return int(flagged.get(obj.pk, 0))


class SaveWatchTimeRuleSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=80)
    folder_id = serializers.IntegerField()
    allowed_seconds = serializers.IntegerField(min_value=60, max_value=10 * 365 * 86400)
    window_days = serializers.IntegerField(min_value=1, max_value=3650, default=180)
    auto_block = serializers.BooleanField(default=False)
    enabled = serializers.BooleanField(default=True)


class WatchTimeRulesSerializer(serializers.Serializer):
    rules = WatchTimeRuleSerializer(many=True)


# ============================================================================= security


class OriginalDownloadSerializer(serializers.Serializer):
    enabled = serializers.BooleanField()
    expires_at = serializers.DateTimeField(allow_null=True)
    enabled_by = serializers.CharField(allow_null=True)


class SecuritySettingsSerializer(serializers.Serializer):
    domains = serializers.ListField(
        child=serializers.CharField(max_length=260), max_length=rules.MAX_ENTRIES, required=False
    )
    override_whitelists = serializers.BooleanField(
        required=False,
        help_text="Use the account whitelist instead of every video's and API request's",
    )
    country_mode = serializers.ChoiceField(choices=ListMode.choices, required=False)
    countries = serializers.ListField(
        child=serializers.CharField(max_length=2),
        max_length=rules.MAX_ENTRIES,
        required=False,
        help_text="ISO 3166-1 alpha-2 codes",
    )
    ip_mode = serializers.ChoiceField(choices=ListMode.choices, required=False)
    ips = serializers.ListField(
        child=serializers.CharField(max_length=50),
        max_length=rules.MAX_ENTRIES,
        required=False,
        help_text="Addresses or CIDR ranges",
    )
    original_download = OriginalDownloadSerializer(read_only=True)


class SetOriginalDownloadSerializer(serializers.Serializer):
    enabled = serializers.BooleanField()


class FairPlayCertificateSerializer(serializers.Serializer):
    filename = serializers.CharField()
    uploaded_at = serializers.DateTimeField()
    subject = serializers.CharField()
    serial = serializers.CharField()
    expires_at = serializers.DateTimeField()
    sha256 = serializers.CharField()


class DrmProviderStatusSerializer(serializers.Serializer):
    name = serializers.CharField(allow_null=True, help_text="DRM_PROVIDER; null for none")
    label = serializers.CharField(allow_null=True)  # type: ignore[assignment]
    configured = serializers.BooleanField(help_text="Real DRM is on")
    systems = serializers.ListField(child=serializers.CharField())
    persistent_licenses = serializers.BooleanField(help_text="Offline downloads are possible")


class FairPlayStatusSerializer(serializers.Serializer):
    available = serializers.BooleanField()
    status = serializers.ChoiceField(
        choices=["provider_required", "plan_excluded", "certificate_required", "ready"]
    )
    message = serializers.CharField()
    provider = DrmProviderStatusSerializer()
    certificate = FairPlayCertificateSerializer(allow_null=True)


class FairPlayUploadSerializer(serializers.Serializer):
    certificate = serializers.FileField(help_text="Apple FairPlay certificate (.cer, DER or PEM)")


# ============================================================================= public API


class ApiDailyPointSerializer(serializers.Serializer):
    date = serializers.DateField()
    views = serializers.IntegerField()
    watchSeconds = serializers.IntegerField()


class ApiVideoAnalyticsSerializer(serializers.Serializer):
    videoId = serializers.CharField()
    title = serializers.CharField()
    start = serializers.DateField()
    end = serializers.DateField()
    views = serializers.IntegerField(help_text="Playbacks started")
    viewers = serializers.IntegerField(help_text="Distinct userIds (or IPs without one)")
    watchSeconds = serializers.IntegerField()
    avgWatchSeconds = serializers.FloatField()
    completionRate = serializers.FloatField(help_text="0 to 1")
    bandwidthBytes = serializers.IntegerField(help_text="Estimated")
    daily = ApiDailyPointSerializer(many=True)
    heatmap = HeatmapBucketSerializer(many=True)


class ApiUserVideoSerializer(serializers.Serializer):
    videoId = serializers.CharField()
    title = serializers.CharField()
    views = serializers.IntegerField()
    watchSeconds = serializers.IntegerField()
    lastSeen = serializers.DateTimeField()


class ApiUserAnalyticsSerializer(serializers.Serializer):
    userId = serializers.CharField()
    start = serializers.DateField()
    end = serializers.DateField()
    views = serializers.IntegerField()
    watchSeconds = serializers.IntegerField()
    lastSeen = serializers.DateTimeField()
    blocked = serializers.BooleanField(help_text="Playback is blocked for this userId")
    videos = ApiUserVideoSerializer(many=True)
