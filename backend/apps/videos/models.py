"""Folders, videos and everything the pipeline produces for them.

Storage layout (``apps.videos.storage``) is keyed by the video's primary key and version, never by
``public_id``: Swap IDs exchanges public ids between two videos without moving any objects.
"""

from __future__ import annotations

import uuid
from datetime import timedelta
from typing import Any, ClassVar

from django.conf import settings
from django.db import models
from django.db.models import Q
from django.db.models.functions import Lower

from apps.core.models import TenantManager, TenantModel, TenantQuerySet


def new_public_id() -> str:
    """32 hex characters, the id customers see in the dashboard, the API and embed codes."""
    return uuid.uuid4().hex


class Folder(TenantModel):
    MAX_DEPTH = 8

    name = models.CharField(max_length=120)
    parent = models.ForeignKey(
        "self", null=True, blank=True, on_delete=models.CASCADE, related_name="children"
    )

    class Meta:
        ordering = ("name",)
        constraints = [
            models.UniqueConstraint(
                "organization", "parent", Lower("name"), name="uniq_folder_name"
            ),
            models.UniqueConstraint(
                "organization",
                Lower("name"),
                condition=Q(parent__isnull=True),
                name="uniq_root_folder_name",
            ),
        ]

    def __str__(self) -> str:
        return self.name

    def ancestors(self) -> list[Folder]:
        """Root first, this folder excluded."""
        chain: list[Folder] = []
        node = self.parent
        while node is not None and len(chain) <= self.MAX_DEPTH:
            chain.append(node)
            node = node.parent
        return list(reversed(chain))

    def path(self) -> list[Folder]:
        return [*self.ancestors(), self]


class Tag(TenantModel):
    name = models.CharField(max_length=40)

    class Meta:
        ordering = ("name",)
        constraints = [models.UniqueConstraint("organization", Lower("name"), name="uniq_tag_name")]

    def __str__(self) -> str:
        return self.name


class VideoStatus(models.TextChoices):
    UPLOADING = "uploading", "Uploading"
    QUEUED = "queued", "Queued"
    PROCESSING = "processing", "Processing"
    READY = "ready", "Ready"
    FAILED = "failed", "Failed"


class VideoQuerySet(TenantQuerySet["Video"]):
    def alive(self) -> VideoQuerySet:
        return self.filter(deleted_at__isnull=True)

    def trashed(self) -> VideoQuerySet:
        return self.filter(deleted_at__isnull=False)


class VideoManager(TenantManager["Video"]):
    def get_queryset(self) -> VideoQuerySet:
        qs = VideoQuerySet(self.model, using=self._db)
        from apps.core.tenancy import get_current_organization

        org = get_current_organization()
        return qs.none() if org is None else qs.filter(organization=org)

    def alive(self) -> VideoQuerySet:
        return self.get_queryset().alive()

    def trashed(self) -> VideoQuerySet:
        return self.get_queryset().trashed()


class Video(TenantModel):
    public_id = models.CharField(max_length=32, unique=True, default=new_public_id)
    title = models.CharField(max_length=255)
    description = models.TextField(blank=True, max_length=5000)
    folder = models.ForeignKey(
        Folder, null=True, blank=True, on_delete=models.SET_NULL, related_name="videos"
    )
    tags = models.ManyToManyField(Tag, blank=True, related_name="videos")

    status = models.CharField(
        max_length=16, choices=VideoStatus.choices, default=VideoStatus.UPLOADING, db_index=True
    )
    progress = models.PositiveSmallIntegerField(default=0)
    error_code = models.CharField(max_length=40, blank=True)
    error_message = models.CharField(max_length=500, blank=True)

    # Source: one object per version in the source bucket.
    version = models.PositiveIntegerField(default=1)
    source_key = models.CharField(max_length=500, blank=True)
    source_filename = models.CharField(max_length=255, blank=True)
    source_size = models.BigIntegerField(default=0)
    source_content_type = models.CharField(max_length=100, blank=True)
    source_url = models.URLField(max_length=2000, blank=True, help_text="URL imports only")
    upload_id = models.CharField(max_length=1024, blank=True, help_text="S3 multipart upload id")

    # From ffprobe.
    duration = models.FloatField(null=True, blank=True)
    width = models.PositiveIntegerField(null=True, blank=True)
    height = models.PositiveIntegerField(null=True, blank=True)
    fps = models.FloatField(null=True, blank=True)
    video_codec = models.CharField(max_length=40, blank=True)
    audio_codec = models.CharField(max_length=40, blank=True)
    has_audio = models.BooleanField(default=True)
    probe = models.JSONField(default=dict, blank=True)

    poster = models.ForeignKey(
        "videos.MediaFile", null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    storage_bytes = models.BigIntegerField(default=0, help_text="Source plus every output")
    params = models.JSONField(
        default=dict, blank=True, help_text="Custom key/value metadata (public API /params)"
    )

    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    uploaded_at = models.DateTimeField(null=True, blank=True)
    processing_started_at = models.DateTimeField(null=True, blank=True)
    ready_at = models.DateTimeField(null=True, blank=True)
    deleted_at = models.DateTimeField(null=True, blank=True, db_index=True)
    deleted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )

    unscoped: ClassVar[models.Manager[Video]] = models.Manager()
    objects: ClassVar[VideoManager] = VideoManager()

    class Meta:
        ordering = ("-created_at",)
        indexes = [
            models.Index(fields=["organization", "deleted_at", "-created_at"]),
            models.Index(fields=["organization", "status"]),
        ]

    def __str__(self) -> str:
        return f"{self.title} ({self.public_id})"

    @property
    def is_deleted(self) -> bool:
        return self.deleted_at is not None

    @property
    def purge_after(self) -> Any:
        if self.deleted_at is None:
            return None
        return self.deleted_at + timedelta(days=settings.TRASH_RETENTION_DAYS)


class Package(models.TextChoices):
    HLS = "hls", "HLS (AES-128)"
    DASH = "dash", "DASH (ClearKey)"


class Rendition(TenantModel):
    """One quality level inside one package of one version."""

    video = models.ForeignKey(Video, on_delete=models.CASCADE, related_name="renditions")
    version = models.PositiveIntegerField()
    package = models.CharField(max_length=8, choices=Package.choices)
    kind = models.CharField(max_length=8, choices=[("video", "Video"), ("audio", "Audio")])
    width = models.PositiveIntegerField(null=True, blank=True)
    height = models.PositiveIntegerField(null=True, blank=True)
    bitrate = models.PositiveIntegerField(help_text="Bits per second")
    codecs = models.CharField(max_length=80, blank=True)
    size_bytes = models.BigIntegerField(default=0)
    prefix = models.CharField(max_length=500, help_text="Key prefix of its segments")

    class Meta:
        ordering = ("package", "kind", "height")
        constraints = [
            models.UniqueConstraint(
                fields=["video", "version", "package", "kind", "height"], name="uniq_rendition"
            )
        ]


class FileKind(models.TextChoices):
    SOURCE = "source", "Original"
    POSTER = "poster", "Poster"
    SPRITE = "sprite", "Seek preview sprite"
    SPRITE_VTT = "sprite_vtt", "Seek preview index"
    MANIFEST = "manifest", "Manifest"
    SUBTITLE = "subtitle", "Subtitle"


class MediaFile(TenantModel):
    video = models.ForeignKey(Video, on_delete=models.CASCADE, related_name="files")
    version = models.PositiveIntegerField()
    kind = models.CharField(max_length=16, choices=FileKind.choices)
    bucket = models.CharField(max_length=63)
    key = models.CharField(max_length=500)
    size_bytes = models.BigIntegerField(default=0)
    content_type = models.CharField(max_length=100, blank=True)
    width = models.PositiveIntegerField(null=True, blank=True)
    height = models.PositiveIntegerField(null=True, blank=True)
    custom = models.BooleanField(default=False, help_text="Uploaded or picked by a person")

    class Meta:
        ordering = ("kind", "-width")
        constraints = [models.UniqueConstraint(fields=["bucket", "key"], name="uniq_media_key")]

    def __str__(self) -> str:
        return self.key


class Chapter(TenantModel):
    MAX_PER_VIDEO = 200

    video = models.ForeignKey(Video, on_delete=models.CASCADE, related_name="chapters")
    start = models.FloatField(help_text="Seconds from the start")
    title = models.CharField(max_length=100)

    class Meta:
        ordering = ("start",)
        constraints = [
            models.UniqueConstraint(fields=["video", "start"], name="uniq_chapter_start")
        ]

    def __str__(self) -> str:
        return f"{self.start:.0f}s {self.title}"


class Subtitle(TenantModel):
    """One caption track. Cues live here, not in a bucket; WebVTT is rendered when played."""

    MAX_PER_VIDEO = 40
    MAX_CUES = 20_000

    class Source(models.TextChoices):
        UPLOAD = "upload", "Uploaded"
        MANUAL = "manual", "Written in the dashboard"
        AI = "ai", "Generated"

    class Status(models.TextChoices):
        READY = "ready", "Ready"
        PROCESSING = "processing", "Generating"
        FAILED = "failed", "Failed"

    video = models.ForeignKey(Video, on_delete=models.CASCADE, related_name="subtitles")
    language = models.CharField(max_length=35, help_text="BCP 47 tag, e.g. en, pt-BR")
    label = models.CharField(max_length=60)
    source = models.CharField(max_length=10, choices=Source.choices)
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.READY)
    error_message = models.CharField(max_length=300, blank=True)
    cues = models.JSONField(default=list, blank=True, help_text="[{start, end, text}] in seconds")
    original_filename = models.CharField(max_length=255, blank=True)
    is_default = models.BooleanField(default=False)
    enabled = models.BooleanField(default=True)

    class Meta:
        ordering = ("language", "label")
        constraints = [
            models.UniqueConstraint(fields=["video", "language"], name="uniq_subtitle_language"),
            models.UniqueConstraint(
                fields=["video"], condition=Q(is_default=True), name="one_default_subtitle"
            ),
        ]

    def __str__(self) -> str:
        return f"{self.label} ({self.language})"
