"""Live streams, their broadcasts (sessions), chat, mutes, polls and quizzes.

A ``LiveStream`` is the long-lived channel a customer configures once and reuses: title, stream
key, DVR, chat mode, recording and the same access rules a video's OTPs carry. Each time an
encoder publishes to it, a ``LiveSession`` records that one broadcast: when it started and ended,
its health samples, peak viewers, where its segments are stored and the video its recording
became. See ``apps.live.services`` for the state machine.

The stream key is shown once (on create and on rotate) and only its SHA-256 hash is kept.
"""

from __future__ import annotations

from typing import Any

from django.conf import settings
from django.db import models
from django.db.models import Q

from apps.core.models import TenantModel
from apps.videos.models import new_public_id

MAX_DVR_WINDOW = 4 * 60 * 60
DEFAULT_DVR_WINDOW = 30 * 60
MAX_SLOW_MODE = 300


class LiveStatus(models.TextChoices):
    IDLE = "idle", "Ready for the encoder"
    LIVE = "live", "Live"
    ENDED = "ended", "Ended"
    SCHEDULED = "scheduled", "Scheduled"


class ChatMode(models.TextChoices):
    ANONYMOUS = "anonymous", "Anonymous (viewers pick a name)"
    AUTHENTICATED = "authenticated", "Authenticated (the OTP's userId and name)"
    OFF = "off", "Off"


class LatencyMode(models.TextChoices):
    LOW = "low", "Low latency"
    NORMAL = "normal", "Normal"


class LiveStream(TenantModel):
    public_id = models.CharField(max_length=32, unique=True, default=new_public_id)
    title = models.CharField(max_length=255)
    description = models.TextField(blank=True, max_length=5000)
    status = models.CharField(
        max_length=12, choices=LiveStatus.choices, default=LiveStatus.IDLE, db_index=True
    )
    scheduled_at = models.DateTimeField(null=True, blank=True)

    key_hash = models.CharField(max_length=64, unique=True, help_text="SHA-256 of the stream key")
    key_hint = models.CharField(max_length=8, help_text="Last characters, for the masked key")
    key_rotated_at = models.DateTimeField(null=True, blank=True)

    dvr_enabled = models.BooleanField(default=False)
    dvr_window = models.PositiveIntegerField(
        default=DEFAULT_DVR_WINDOW, help_text="Seconds viewers can rewind, up to 4 hours"
    )
    chat_mode = models.CharField(
        max_length=16, choices=ChatMode.choices, default=ChatMode.ANONYMOUS
    )
    slow_mode_seconds = models.PositiveIntegerField(default=0)
    record = models.BooleanField(default=True, help_text="Turn each broadcast into a VOD")
    latency_mode = models.CharField(
        max_length=8, choices=LatencyMode.choices, default=LatencyMode.NORMAL
    )
    player = models.ForeignKey(
        "playback.PlayerProfile", null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    # Access rules applied to every OTP for the stream that does not send its own (like a policy).
    domains = models.JSONField(default=list, blank=True)
    ip_geo = models.JSONField(default=dict, blank=True)
    watermark = models.JSONField(default=list, blank=True, help_text="Watermark layers")
    watermark_template = models.ForeignKey(
        "playback.WatermarkTemplate",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="+",
    )

    is_sample = models.BooleanField(
        default=False, help_text="Demo data: never polled for health or ended by the health check"
    )
    started_at = models.DateTimeField(null=True, blank=True, help_text="Latest broadcast")
    ended_at = models.DateTimeField(null=True, blank=True)
    end_reason = models.CharField(max_length=20, blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )

    class Meta:
        ordering = ("-created_at",)
        indexes = [models.Index(fields=["organization", "status", "-created_at"])]

    def __str__(self) -> str:
        return f"{self.title} ({self.public_id})"

    @property
    def path(self) -> str:
        """The MediaMTX path an encoder publishes to."""
        return f"live/{self.public_id}"


class LiveSession(TenantModel):
    """One broadcast: from the encoder connecting (MediaMTX ``runOnReady``) to it leaving."""

    class Status(models.TextChoices):
        ACTIVE = "active", "Live"
        ENDED = "ended", "Ended"

    class Recording(models.TextChoices):
        OFF = "off", "Not recorded"
        PENDING = "pending", "Waiting for the last segments"
        PROCESSING = "processing", "Processing"
        READY = "ready", "Ready"
        FAILED = "failed", "Failed"

    stream = models.ForeignKey(LiveStream, on_delete=models.CASCADE, related_name="sessions")
    status = models.CharField(max_length=8, choices=Status.choices, default=Status.ACTIVE)
    started_at = models.DateTimeField()
    ended_at = models.DateTimeField(null=True, blank=True)
    end_reason = models.CharField(max_length=20, blank=True)
    source_id = models.CharField(max_length=64, blank=True, help_text="MediaMTX source id")
    source_type = models.CharField(max_length=20, blank=True, help_text="rtmpConn, srtConn")
    source_info = models.JSONField(
        default=dict, blank=True, help_text="Probe: width, height, fps, keyframeInterval, codecs"
    )
    transcoder_runs = models.PositiveIntegerField(default=0)
    ladder = models.JSONField(default=list, blank=True, help_text="Rendition heights")
    segment_seconds = models.PositiveSmallIntegerField(default=4)
    prefix = models.CharField(max_length=200, blank=True, help_text="Media-bucket key prefix")
    record = models.BooleanField(default=False)
    peak_viewers = models.PositiveIntegerField(default=0)
    health = models.JSONField(default=list, blank=True, help_text="Recent health samples")
    last_health_at = models.DateTimeField(null=True, blank=True)
    recording_status = models.CharField(
        max_length=12, choices=Recording.choices, default=Recording.OFF
    )
    recording_error = models.CharField(max_length=300, blank=True)
    segments_deleted_at = models.DateTimeField(
        null=True, blank=True, help_text="When the live segments were removed from storage"
    )
    video = models.ForeignKey(
        "videos.Video", null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )

    class Meta:
        ordering = ("-started_at",)
        constraints = [
            models.UniqueConstraint(
                fields=["stream"], condition=Q(status="active"), name="one_active_live_session"
            )
        ]

    def __str__(self) -> str:
        return f"{self.stream_id} session {self.pk}"

    @property
    def duration(self) -> float | None:
        if self.ended_at is None:
            return None
        return max(0.0, (self.ended_at - self.started_at).total_seconds())


class ChatMessage(TenantModel):
    MAX_LENGTH = 300

    class Role(models.TextChoices):
        VIEWER = "viewer", "Viewer"
        MODERATOR = "moderator", "Moderator"

    stream = models.ForeignKey(LiveStream, on_delete=models.CASCADE, related_name="messages")
    session = models.ForeignKey(
        LiveSession, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    author_key = models.CharField(max_length=32, help_text="Opaque viewer id, used for mutes")
    author_user_id = models.CharField(max_length=128, blank=True, help_text="The OTP's userId")
    author_name = models.CharField(max_length=40)
    role = models.CharField(max_length=10, choices=Role.choices, default=Role.VIEWER)
    text = models.TextField(max_length=MAX_LENGTH, help_text="Plain text; escaped when shown")
    deleted_at = models.DateTimeField(null=True, blank=True)
    deleted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )

    class Meta:
        ordering = ("-created_at",)
        indexes = [models.Index(fields=["stream", "-created_at"])]

    def __str__(self) -> str:
        return f"{self.author_name}: {self.text[:40]}"


class ChatMute(TenantModel):
    stream = models.ForeignKey(LiveStream, on_delete=models.CASCADE, related_name="mutes")
    author_key = models.CharField(max_length=32)
    author_name = models.CharField(max_length=40, blank=True)
    until = models.DateTimeField(null=True, blank=True, help_text="Empty: until unmuted")
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )

    class Meta:
        ordering = ("-created_at",)
        constraints = [
            models.UniqueConstraint(fields=["stream", "author_key"], name="uniq_chat_mute")
        ]

    def __str__(self) -> str:
        return f"mute {self.author_name or self.author_key}"


class Poll(TenantModel):
    MIN_OPTIONS = 2
    MAX_OPTIONS = 6
    MAX_PER_STREAM = 100

    class Kind(models.TextChoices):
        POLL = "poll", "Poll"
        QUIZ = "quiz", "Quiz"

    class Status(models.TextChoices):
        DRAFT = "draft", "Draft"
        OPEN = "open", "Open"
        CLOSED = "closed", "Closed"

    stream = models.ForeignKey(LiveStream, on_delete=models.CASCADE, related_name="polls")
    kind = models.CharField(max_length=8, choices=Kind.choices, default=Kind.POLL)
    question = models.CharField(max_length=200)
    options = models.JSONField(default=list, help_text="2 to 6 answer texts")
    correct_option = models.PositiveSmallIntegerField(
        null=True, blank=True, help_text="Quizzes: index of the right answer"
    )
    status = models.CharField(max_length=8, choices=Status.choices, default=Status.DRAFT)
    revealed = models.BooleanField(
        default=False, help_text="Results (and a quiz's answer) shown to viewers"
    )
    opened_at = models.DateTimeField(null=True, blank=True)
    closed_at = models.DateTimeField(null=True, blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )

    class Meta:
        ordering = ("-created_at",)

    def __str__(self) -> str:
        return self.question

    def counts(self) -> list[int]:
        tally = [0] * len(self.options or [])
        rows: Any = (
            PollVote.unscoped.filter(poll=self)
            .values("option")
            .annotate(n=models.Count("id"))
            .order_by()
        )
        for row in rows:
            if 0 <= row["option"] < len(tally):
                tally[row["option"]] = row["n"]
        return tally


class PollVote(TenantModel):
    poll = models.ForeignKey(Poll, on_delete=models.CASCADE, related_name="votes")
    voter_key = models.CharField(max_length=32)
    option = models.PositiveSmallIntegerField()

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["poll", "voter_key"], name="one_vote_per_viewer")
        ]
