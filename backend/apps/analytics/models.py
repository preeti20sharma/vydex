"""Analytics and piracy models.

Two kinds of rows live here:

* **Event store tables** (``PlaybackEvent``, ``SecurityEvent``) back the SQL event store
  (``apps.analytics.store.sql``), used in local development and tests. In Docker and production the
  same events go to ClickHouse instead (``apps.analytics.store.clickhouse``). These tables are
  written and read only through the store, which filters every query by organization, so they
  keep the organization as a plain ``org_id`` column (like the ClickHouse tables) rather than
  extending ``TenantModel``.
* **Tenant rows** (settings, findings, blocks, watch-time rules, daily bandwidth) are ordinary
  ``TenantModel`` rows in Postgres, whatever the event store.
"""

from __future__ import annotations

from django.conf import settings
from django.db import models
from django.db.models import Q

from apps.core.models import TenantModel

# ============================================================================= event store (SQL)


class PlaybackEvent(models.Model):
    """One player or server event of a playback session. Mirrors ClickHouse ``playback_events``.

    ``event`` is one of ``session`` (server: session started), ``start``, ``heartbeat``,
    ``pause``, ``seek``, ``ended``, ``error`` (player), ``license`` (server: first key released to
    the session) and ``manifest`` (server: first manifest served to the session).
    """

    org_id = models.UUIDField()
    video_id = models.CharField(max_length=32)
    session_id = models.CharField(max_length=32)
    user_id = models.CharField(max_length=128, blank=True)
    viewer = models.CharField(max_length=140, help_text="user_id, else ip:<address>")
    ip = models.CharField(max_length=45, blank=True)
    country = models.CharField(max_length=2, blank=True)
    device = models.CharField(max_length=16, blank=True)
    browser = models.CharField(max_length=32, blank=True)
    os = models.CharField(max_length=32, blank=True)
    device_fingerprint = models.CharField(max_length=32, blank=True)
    referrer_domain = models.CharField(max_length=255, blank=True)
    event = models.CharField(max_length=16)
    position = models.FloatField(default=0)
    watched_ms = models.PositiveIntegerField(default=0)
    rendition_height = models.PositiveIntegerField(default=0)
    bitrate = models.PositiveBigIntegerField(default=0)
    buffer_ms = models.PositiveIntegerField(default=0)
    dropped_frames = models.PositiveIntegerField(default=0)
    error_code = models.CharField(max_length=64, blank=True)
    bytes_estimate = models.PositiveBigIntegerField(default=0)
    ts = models.DateTimeField()

    class Meta:
        indexes = [
            models.Index(fields=["org_id", "ts"]),
            models.Index(fields=["org_id", "video_id", "ts"]),
            models.Index(fields=["org_id", "viewer", "ts"]),
            models.Index(fields=["org_id", "session_id"]),
        ]

    def __str__(self) -> str:
        return f"{self.event} {self.video_id} {self.ts:%Y-%m-%d %H:%M:%S}"


class SecurityEvent(models.Model):
    """A refusal or suspicious signal. Mirrors ClickHouse ``security_events``.

    ``blocked`` is true when the event stopped playback (a refused session or license request).
    """

    org_id = models.UUIDField()
    user_id = models.CharField(max_length=128, blank=True)
    viewer = models.CharField(max_length=140)
    session_id = models.CharField(max_length=32, blank=True)
    video_id = models.CharField(max_length=32, blank=True)
    ip = models.CharField(max_length=45, blank=True)
    country = models.CharField(max_length=2, blank=True)
    device_fingerprint = models.CharField(max_length=32, blank=True)
    user_agent = models.CharField(max_length=500, blank=True)
    reason = models.CharField(max_length=48)
    detail = models.CharField(max_length=200, blank=True)
    blocked = models.BooleanField(default=False)
    severity = models.PositiveSmallIntegerField(default=0)
    ts = models.DateTimeField()

    class Meta:
        indexes = [
            models.Index(fields=["org_id", "ts"]),
            models.Index(fields=["org_id", "viewer", "ts"]),
            models.Index(fields=["org_id", "session_id"]),
        ]

    def __str__(self) -> str:
        return f"{self.reason} {self.viewer} {self.ts:%Y-%m-%d %H:%M:%S}"


# ============================================================================= metering


class BandwidthDaily(TenantModel):
    """Estimated bytes delivered per organization per UTC day (rendition bitrate x watched
    seconds), added up as events are flushed. Phase 9 meters plans from it: see
    ``apps.analytics.ingest.bandwidth_bytes``."""

    day = models.DateField()
    bytes = models.PositiveBigIntegerField(default=0)

    class Meta:
        ordering = ("-day",)
        constraints = [
            models.UniqueConstraint(fields=["organization", "day"], name="uniq_bandwidth_day")
        ]

    def __str__(self) -> str:
        return f"{self.day}: {self.bytes} bytes"


# ============================================================================= security settings


class ListMode(models.TextChoices):
    OFF = "off", "Off"
    BLOCK = "block", "Block the listed entries"
    ALLOW = "allow", "Allow only the listed entries"


class SecuritySettings(TenantModel):
    """Account-wide playback rules (dashboard Security page). One row per organization.

    Applied when a playback session starts, after the OTP's own rules. With
    ``override_whitelists`` on, ``domains`` replaces every OTP's and policy's domain whitelist.
    """

    domains = models.JSONField(default=list, blank=True)
    override_whitelists = models.BooleanField(default=False)
    country_mode = models.CharField(max_length=8, choices=ListMode.choices, default=ListMode.OFF)
    countries = models.JSONField(default=list, blank=True)
    ip_mode = models.CharField(max_length=8, choices=ListMode.choices, default=ListMode.OFF)
    ips = models.JSONField(default=list, blank=True)
    original_download_until = models.DateTimeField(null=True, blank=True)
    original_download_enabled_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    fairplay_certificate = models.TextField(blank=True, help_text="Encrypted, base64 DER")
    fairplay_filename = models.CharField(max_length=255, blank=True)
    fairplay_info = models.JSONField(default=dict, blank=True)
    fairplay_uploaded_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        verbose_name_plural = "security settings"
        constraints = [
            models.UniqueConstraint(fields=["organization"], name="uniq_security_settings")
        ]

    def __str__(self) -> str:
        return f"Security settings ({self.organization_id})"


class Priority(models.TextChoices):
    NONE = "none", "None"
    LOW = "low", "Low"
    MEDIUM = "medium", "Medium"
    HIGH = "high", "High"


class PiracySettings(TenantModel):
    """Rule weights, thresholds, auto-block and the concurrent-session limit. One per org."""

    low_threshold = models.PositiveIntegerField(default=10)
    medium_threshold = models.PositiveIntegerField(default=40)
    high_threshold = models.PositiveIntegerField(default=80)
    weights = models.JSONField(default=dict, blank=True, help_text="rule -> weight overrides")
    sharing_sessions = models.PositiveSmallIntegerField(
        default=3, help_text="Flag a userId with more concurrent sessions than this"
    )
    sharing_ips = models.PositiveSmallIntegerField(
        default=5, help_text="Flag a userId seen from more distinct IPs than this in 24 hours"
    )
    sharing_countries = models.PositiveSmallIntegerField(
        default=2, help_text="Flag a userId seen from more countries than this in 24 hours"
    )
    license_failures = models.PositiveSmallIntegerField(
        default=5, help_text="Flag a session with this many refused license requests"
    )
    auto_block = models.BooleanField(default=False)
    auto_block_priority = models.CharField(
        max_length=8,
        choices=[(Priority.MEDIUM, "Medium"), (Priority.HIGH, "High")],
        default=Priority.HIGH,
    )
    auto_block_ip = models.BooleanField(default=False, help_text="Also block the latest IP")
    auto_block_hours = models.PositiveIntegerField(default=24, help_text="0 = until unblocked")
    concurrent_limit = models.PositiveSmallIntegerField(
        null=True, blank=True, help_text="Refuse more live sessions per userId (empty = off)"
    )

    class Meta:
        verbose_name_plural = "piracy settings"
        constraints = [
            models.UniqueConstraint(fields=["organization"], name="uniq_piracy_settings")
        ]

    def __str__(self) -> str:
        return f"Piracy settings ({self.organization_id})"


# ============================================================================= piracy tracker


class PiracyFinding(TenantModel):
    """A piracy rule that fired for a viewer (and usually a session), with the evidence.

    ``viewer`` is the OTP's ``userId``, or ``ip:<address>`` for anonymous viewers. ``dedupe_key``
    stops a rule from recording the same thing twice (for example once per session).
    """

    rule = models.CharField(max_length=32)
    viewer = models.CharField(max_length=140)
    user_id = models.CharField(max_length=128, blank=True)
    session_id = models.CharField(max_length=32, blank=True)
    video_id = models.CharField(max_length=32, blank=True)
    ip = models.CharField(max_length=45, blank=True)
    country = models.CharField(max_length=2, blank=True)
    device_fingerprint = models.CharField(max_length=32, blank=True)
    user_agent = models.CharField(max_length=500, blank=True)
    weight = models.PositiveSmallIntegerField(default=0)
    blocked = models.BooleanField(default=False, help_text="Playback was refused")
    detail = models.JSONField(default=dict, blank=True)
    dedupe_key = models.CharField(max_length=200)
    occurred_at = models.DateTimeField()

    class Meta:
        ordering = ("-occurred_at",)
        constraints = [
            models.UniqueConstraint(fields=["organization", "dedupe_key"], name="uniq_finding")
        ]
        indexes = [
            models.Index(fields=["organization", "occurred_at"]),
            models.Index(fields=["organization", "viewer", "occurred_at"]),
        ]

    def __str__(self) -> str:
        return f"{self.rule} {self.viewer}"


class BlockedEntity(TenantModel):
    """A userId or IP address that may not start playback (refused with ``blocked``)."""

    class Type(models.TextChoices):
        USER_ID = "user_id", "User ID"
        IP = "ip", "IP address"

    class Source(models.TextChoices):
        MANUAL = "manual", "Blocked by a team member"
        AUTO = "auto", "Auto-block (severity)"
        WATCH_RULE = "watch_rule", "Watch-time rule"

    type = models.CharField(max_length=8, choices=Type.choices)
    value = models.CharField(max_length=128)
    reason = models.CharField(max_length=300, blank=True)
    source = models.CharField(max_length=12, choices=Source.choices, default=Source.MANUAL)
    expires_at = models.DateTimeField(null=True, blank=True, help_text="Empty: until unblocked")
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    unblocked_at = models.DateTimeField(null=True, blank=True)
    unblocked_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )

    class Meta:
        ordering = ("-created_at",)
        verbose_name_plural = "blocked entities"
        constraints = [
            models.UniqueConstraint(
                fields=["organization", "type", "value"],
                condition=Q(unblocked_at__isnull=True),
                name="uniq_open_block",
            )
        ]
        indexes = [models.Index(fields=["organization", "type", "value"])]

    def __str__(self) -> str:
        return f"{self.type}:{self.value}"


class ViewerAction(TenantModel):
    """What the team did about a viewer (warn, block, unblock), for the piracy timeline."""

    class Kind(models.TextChoices):
        WARN = "warn", "Warned"
        BLOCK = "block", "Blocked"
        UNBLOCK = "unblock", "Unblocked"

    kind = models.CharField(max_length=8, choices=Kind.choices)
    viewer = models.CharField(max_length=140)
    note = models.CharField(max_length=300, blank=True)
    automatic = models.BooleanField(default=False)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )

    class Meta:
        ordering = ("-created_at",)
        indexes = [models.Index(fields=["organization", "viewer"])]

    def __str__(self) -> str:
        return f"{self.kind} {self.viewer}"


class WatchTimeRule(TenantModel):
    """Cap how long one userId may watch a folder (a course, subfolders included) within a
    rolling window. Viewers over the cap are flagged, and blocked when ``auto_block`` is on."""

    MAX_PER_ORG = 100

    name = models.CharField(max_length=80)
    folder = models.ForeignKey("videos.Folder", on_delete=models.CASCADE, related_name="+")
    allowed_seconds = models.PositiveIntegerField()
    window_days = models.PositiveSmallIntegerField(default=180)
    auto_block = models.BooleanField(default=False)
    enabled = models.BooleanField(default=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )

    class Meta:
        ordering = ("name",)

    def __str__(self) -> str:
        return self.name
