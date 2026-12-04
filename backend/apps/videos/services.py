"""Library rules: uploads and plan limits, editing, folders and tags, trash, posters, Swap IDs.

Views (and the public API in phase 6) call these functions and turn ``VideoError`` into a response,
so every rule lives in one place.
"""

from __future__ import annotations

import io
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

import structlog
from django.conf import settings
from django.db import transaction
from django.db.models import F, Sum
from django.db.models.functions import Greatest
from django.http import HttpRequest
from django.utils import timezone

from apps.accounts.models import Organization, User
from apps.billing.metering import storage_limit_gb
from apps.billing.services import current_subscription
from apps.core import audit
from apps.core.tenancy import tenant_context

from . import pipeline, signals, storage
from .models import FileKind, Folder, MediaFile, Tag, Video, VideoStatus, new_public_id

log = structlog.get_logger(__name__)

GB = 10**9  # decimal, the same unit billing meters in (apps.billing.metering.GB)
VIDEO_EXTENSIONS = frozenset(
    {".mp4", ".m4v", ".mov", ".mkv", ".webm", ".avi", ".wmv", ".flv", ".mpg", ".mpeg", ".ts",
     ".mts", ".m2ts", ".3gp", ".mxf", ".ogv"}
)  # fmt: skip
MAX_TAGS = 20
POSTER_MAX_BYTES = 5 * 1024 * 1024
POSTER_WIDTHS = (1280, 640, 320)
STALE_UPLOAD_AFTER = timedelta(days=2)


@dataclass
class VideoError(Exception):
    code: str
    message: str
    status: int = 400


# ----------------------------------------------------------------------------- usage and limits


@dataclass(frozen=True)
class Usage:
    storage_bytes: int
    videos: int


def usage(org: Organization) -> Usage:
    """Storage counts every video still stored, trash included, until it is purged."""
    rows = Video.unscoped.filter(organization=org)
    stored = rows.aggregate(total=Sum(Greatest(F("storage_bytes"), F("source_size"))))["total"]
    return Usage(storage_bytes=int(stored or 0), videos=rows.filter(deleted_at=None).count())


def remaining_storage(org: Organization) -> int:
    sub = current_subscription(org)
    if sub is None or not sub.is_current:
        return 0
    return max(0, storage_limit_gb(sub) * GB - usage(org).storage_bytes)


def check_can_add(org: Organization, size: int = 0, count: int = 1) -> None:
    sub = current_subscription(org)
    if sub is None or not sub.is_current:
        raise VideoError(
            "plan_inactive", "Your plan has ended. Choose a plan to upload videos.", status=402
        )
    used = usage(org)
    if sub.max_videos is not None and used.videos + count > sub.max_videos:
        raise VideoError(
            "video_limit",
            f"Your plan allows {sub.max_videos} videos. Delete one or upgrade to add more.",
            status=402,
        )
    if size and used.storage_bytes + size > storage_limit_gb(sub) * GB:
        raise VideoError(
            "storage_limit",
            "This file is larger than your remaining storage. Free up space or upgrade.",
            status=402,
        )


def validate_source(filename: str, size: int) -> None:
    if Path(filename).suffix.lower() not in VIDEO_EXTENSIONS:
        raise VideoError(
            "unsupported_type", "Upload a video file such as MP4, MOV, MKV, WebM or AVI."
        )
    if size <= 0:
        raise VideoError("empty_file", "This file is empty.")
    if size > settings.MAX_UPLOAD_BYTES:
        limit = settings.MAX_UPLOAD_BYTES // GB
        raise VideoError("too_large", f"Files can be up to {limit} GB.")


def default_title(filename: str) -> str:
    stem = Path(filename).stem.replace("_", " ").replace("-", " ").strip()
    return (" ".join(stem.split()) or "Untitled video")[:255]


# ----------------------------------------------------------------------------- upload


def create_upload(
    org: Organization,
    user: User | None,
    *,
    filename: str,
    size: int,
    content_type: str = "",
    title: str = "",
    folder: Folder | None = None,
) -> tuple[Video, int]:
    """Create the video row and an S3 multipart upload; returns ``(video, part size)``."""
    validate_source(filename, size)
    check_can_add(org, size)
    with tenant_context(org):
        video = Video.objects.create(
            title=title.strip()[:255] or default_title(filename),
            folder=folder,
            source_filename=Path(filename).name[:255],
            source_size=size,
            source_content_type=content_type[:100],
            created_by=user,
        )
        video.source_key = storage.source_key(video, filename)
        try:
            video.upload_id = storage.create_multipart(video.source_key, content_type)
        except Exception as exc:
            video.delete()
            log.exception("upload.create_failed", org=org.pk)
            raise VideoError(
                "storage_unavailable", "Uploads are unavailable right now. Try again.", status=503
            ) from exc
        video.save(update_fields=["source_key", "upload_id"])
    return video, storage.part_size_for(size)


def _require_uploading(video: Video) -> None:
    if video.status != VideoStatus.UPLOADING or not video.upload_id:
        raise VideoError("not_uploading", "This upload has already finished.", status=409)


def sign_parts(video: Video, part_numbers: Iterable[int]) -> dict[int, str]:
    _require_uploading(video)
    numbers = sorted(set(part_numbers))
    if not numbers or numbers[0] < 1 or numbers[-1] > storage.MAX_PARTS or len(numbers) > 100:
        raise VideoError("invalid_parts", "Ask for 1 to 100 part numbers between 1 and 10000.")
    return {n: storage.presign_part(video.source_key, video.upload_id, n) for n in numbers}


def upload_parts(video: Video) -> list[dict[str, Any]]:
    _require_uploading(video)
    return storage.list_parts(video.source_key, video.upload_id)


def complete_upload(video: Video, parts: list[dict[str, Any]]) -> Video:
    _require_uploading(video)
    try:
        storage.complete_multipart(video.source_key, video.upload_id, parts)
    except Exception as exc:
        log.warning("upload.complete_failed", video=video.pk, error=str(exc))
        raise VideoError(
            "upload_incomplete", "Some parts of the file did not arrive. Upload it again."
        ) from exc
    head = storage.head(storage.source_bucket(), video.source_key)
    if head is None:
        raise VideoError("upload_incomplete", "The file did not arrive. Upload it again.")
    return mark_uploaded(video, size=int(head["ContentLength"]))


def mark_uploaded(video: Video, *, size: int) -> Video:
    """The source is in the bucket: record it and start processing."""
    extra = size - video.source_size
    if extra > 0:
        # The browser declared a smaller file than it sent; the limit still applies.
        try:
            check_can_add(video.organization, extra, count=0)
        except VideoError:
            storage.delete_keys(storage.source_bucket(), [video.source_key])
            pipeline.set_status(
                video,
                VideoStatus.FAILED,
                upload_id="",
                error_code="storage_limit",
                error_message="This file is larger than your remaining storage.",
            )
            return video
    with tenant_context(video.organization):
        video.source_size = size
        video.upload_id = ""
        video.uploaded_at = timezone.now()
        video.save(update_fields=["source_size", "upload_id", "uploaded_at"])
        MediaFile.objects.update_or_create(
            bucket=storage.source_bucket(),
            key=video.source_key,
            defaults={
                "video": video,
                "version": video.version,
                "kind": FileKind.SOURCE,
                "size_bytes": size,
                "content_type": video.source_content_type,
            },
        )
    signals.video_uploaded.send(sender=Video, video=video)
    pipeline.start(video)
    return video


def abort_upload(video: Video) -> None:
    _require_uploading(video)
    storage.abort_multipart(video.source_key, video.upload_id)
    video.delete()


def import_url(
    org: Organization, user: User | None, *, url: str, title: str = "", folder: Folder | None = None
) -> Video:
    from .imports import ImportRefused, validate_url

    try:
        validate_url(url)
    except ImportRefused as exc:
        raise VideoError(exc.code, str(exc)) from exc
    check_can_add(org)
    if remaining_storage(org) <= 0:
        raise VideoError("storage_limit", "Your storage is full. Free up space or upgrade.", 402)
    name = Path(url.split("?", 1)[0]).name or "video.mp4"
    if Path(name).suffix.lower() not in VIDEO_EXTENSIONS:
        name = f"{Path(name).stem or 'video'}.mp4"
    with tenant_context(org):
        video = Video.objects.create(
            title=title.strip()[:255] or default_title(name),
            folder=folder,
            source_filename=name[:255],
            source_url=url,
            created_by=user,
        )
        video.source_key = storage.source_key(video, name)
        video.save(update_fields=["source_key"])
    from workers.media import fetch_url

    pk, version = video.pk, video.version
    transaction.on_commit(lambda: fetch_url.delay(pk, version))
    return video


def retry(video: Video) -> Video:
    if video.status != VideoStatus.FAILED or not video.uploaded_at:
        raise VideoError(
            "not_retryable", "Only failed videos with an uploaded file can be retried."
        )
    pipeline.start(video)
    return video


# ----------------------------------------------------------------------------- editing


def resolve_tags(org: Organization, names: Iterable[str]) -> list[Tag]:
    cleaned: dict[str, str] = {}
    for raw in names:
        name = " ".join(str(raw).split())[:40]
        if name:
            cleaned.setdefault(name.lower(), name)
    if len(cleaned) > MAX_TAGS:
        raise VideoError("too_many_tags", f"A video can have up to {MAX_TAGS} tags.")
    tags = []
    with tenant_context(org):
        existing = {t.name.lower(): t for t in Tag.objects.all()}
        for key, name in cleaned.items():
            tags.append(existing.get(key) or Tag.objects.create(name=name))
    return tags


def update_video(video: Video, data: dict[str, Any]) -> Video:
    fields = []
    for name in ("title", "description", "folder"):
        if name in data:
            setattr(video, name, data[name])
            fields.append(name)
    if fields:
        video.save(update_fields=fields)
    if "tags" in data:
        video.tags.set(resolve_tags(video.organization, data["tags"]))
    signals.video_updated.send(sender=Video, video=video)
    return video


def move(videos: Iterable[Video], folder: Folder | None) -> int:
    ids = [v.pk for v in videos]
    return Video.unscoped.filter(pk__in=ids).update(folder=folder)


def add_tags(videos: Iterable[Video], names: Iterable[str]) -> None:
    videos = list(videos)
    if not videos:
        return
    tags = resolve_tags(videos[0].organization, names)
    for video in videos:
        current = set(video.tags.all())
        if len(current | set(tags)) > MAX_TAGS:
            raise VideoError("too_many_tags", f"A video can have up to {MAX_TAGS} tags.")
        video.tags.add(*tags)


def remove_tags(videos: Iterable[Video], names: Iterable[str]) -> None:
    lowered = {n.strip().lower() for n in names}
    for video in videos:
        video.tags.remove(*[t for t in video.tags.all() if t.name.lower() in lowered])


@transaction.atomic
def swap_ids(a: Video, b: Video, user: User | None, request: HttpRequest | None = None) -> None:
    """Exchange public ids, so embeds of ``a`` now play ``b``'s content and the other way round."""
    if a.pk == b.pk:
        raise VideoError("same_video", "Pick two different videos.")
    if a.is_deleted or b.is_deleted:
        raise VideoError("in_trash", "Restore both videos from the trash first.", status=409)
    first, second = a.public_id, b.public_id
    Video.unscoped.filter(pk=a.pk).update(public_id=new_public_id())
    Video.unscoped.filter(pk=b.pk).update(public_id=first)
    Video.unscoped.filter(pk=a.pk).update(public_id=second)
    a.public_id, b.public_id = second, first
    audit.record(
        organization=a.organization,
        actor=user,
        action="video.ids_swapped",
        target=a,
        request=request,
        ids=[first, second],
    )
    for video in (a, b):
        signals.video_updated.send(sender=Video, video=video)


# ----------------------------------------------------------------------------- posters


def set_poster(video: Video, poster: MediaFile) -> None:
    Video.unscoped.filter(pk=video.pk).update(poster=poster)
    video.poster = poster
    signals.poster_uploaded.send(sender=Video, video=video)
    pipeline.publish(video, posterChanged=True)


def upload_poster(video: Video, upload: Any) -> MediaFile:
    """A JPG or PNG from the dashboard, re-encoded to JPEG in the standard widths."""
    from PIL import Image, UnidentifiedImageError

    if upload.size > POSTER_MAX_BYTES:
        raise VideoError("too_large", "Posters can be up to 5 MB.")
    try:
        with Image.open(upload) as img:
            if img.format not in {"JPEG", "PNG"}:
                raise VideoError("unsupported_type", "Upload a JPG or PNG image.")
            image = img.convert("RGB")
    except (UnidentifiedImageError, OSError) as exc:
        raise VideoError("unsupported_type", "Upload a JPG or PNG image.") from exc
    if image.width < 160 or image.height < 90:
        raise VideoError("too_small", "Posters must be at least 160 by 90 pixels.")

    stamp = timezone.now().strftime("%Y%m%d%H%M%S")
    prefix = f"{storage.video_prefix(video)}posters/"
    widths = [w for w in POSTER_WIDTHS if w <= image.width] or [image.width]
    largest: MediaFile | None = None
    with tenant_context(video.organization):
        for width in widths:
            height = max(2, round(image.height * width / image.width))
            buffer = io.BytesIO()
            image.resize((width, height), Image.Resampling.LANCZOS).save(
                buffer, "JPEG", quality=88, optimize=True
            )
            key = f"{prefix}custom_{stamp}_{width}.jpg"
            size = storage.upload_bytes(
                buffer.getvalue(), storage.media_bucket(), key, "image/jpeg"
            )
            media, _ = MediaFile.objects.update_or_create(
                bucket=storage.media_bucket(),
                key=key,
                defaults={
                    "video": video,
                    "version": video.version,
                    "kind": FileKind.POSTER,
                    "size_bytes": size,
                    "content_type": "image/jpeg",
                    "width": width,
                    "height": height,
                    "custom": True,
                },
            )
            if largest is None:
                largest = media
    assert largest is not None  # noqa: S101
    Video.unscoped.filter(pk=video.pk).update(storage_bytes=F("storage_bytes") + largest.size_bytes)
    set_poster(video, largest)
    return largest


def poster_from_frame(video: Video, at: float) -> None:
    if video.status != VideoStatus.READY or not video.duration:
        raise VideoError("not_ready", "Pick a frame once the video has finished processing.", 409)
    if not 0 <= at <= video.duration:
        raise VideoError("invalid_time", "Pick a time within the video.")
    from workers.media import poster_from_frame as task

    pk, version = video.pk, video.version
    transaction.on_commit(lambda: task.delay(pk, version, at))


# ----------------------------------------------------------------------------- trash


def trash(videos: Iterable[Video], user: User | None, request: HttpRequest | None = None) -> int:
    """Move to the trash; playback stops at once. Unfinished uploads are discarded outright."""
    count = 0
    for video in videos:
        if video.is_deleted:
            continue
        if video.status == VideoStatus.UPLOADING and video.upload_id:
            storage.abort_multipart(video.source_key, video.upload_id)
            video.delete()
            count += 1
            continue
        Video.unscoped.filter(pk=video.pk).update(deleted_at=timezone.now(), deleted_by=user)
        video.deleted_at = timezone.now()
        audit.record(
            organization=video.organization,
            actor=user,
            action="video.trashed",
            target=video,
            request=request,
            title=video.title,
        )
        signals.video_deleted.send(sender=Video, video=video)
        count += 1
    return count


def restore(
    videos: Iterable[Video], user: User | None = None, request: HttpRequest | None = None
) -> int:
    videos = [v for v in videos if v.is_deleted]
    if not videos:
        return 0
    check_can_add(videos[0].organization, count=len(videos))
    count = Video.unscoped.filter(pk__in=[v.pk for v in videos]).update(
        deleted_at=None, deleted_by=None
    )
    for video in videos:
        audit.record(
            organization=video.organization,
            actor=user,
            action="video.restored",
            target=video,
            request=request,
            title=video.title,
        )
    return count


def purge(video: Video, user: User | None = None, request: HttpRequest | None = None) -> None:
    """Delete a video and every stored object for good."""
    if video.upload_id:
        storage.abort_multipart(video.source_key, video.upload_id)
    for prefix in storage.all_video_prefixes(video):
        storage.delete_prefix(storage.media_bucket(), prefix)
    storage.delete_prefix(storage.source_bucket(), storage.all_video_prefixes(video)[0])
    audit.record(
        organization=video.organization,
        actor=user,
        action="video.purged",
        target=video,
        request=request,
        title=video.title,
        id=video.public_id,
    )
    video.delete()


def purge_expired(now: datetime | None = None) -> int:
    """Celery Beat: empty trash older than the retention period and abandoned uploads."""
    now = now or timezone.now()
    cutoff = now - timedelta(days=settings.TRASH_RETENTION_DAYS)
    purged = 0
    for video in Video.unscoped.select_related("organization").filter(deleted_at__lt=cutoff):
        purge(video)
        purged += 1
    stale = Video.unscoped.select_related("organization").filter(
        status=VideoStatus.UPLOADING, created_at__lt=now - STALE_UPLOAD_AFTER
    )
    for video in stale:
        purge(video)
        purged += 1
    return purged


# ----------------------------------------------------------------------------- folders


def _check_name(name: str) -> str:
    name = " ".join(name.split())
    if not name:
        raise VideoError("invalid_name", "Give the folder a name.")
    if "/" in name:
        raise VideoError("invalid_name", "Folder names cannot contain a slash.")
    return name[:120]


def _check_unique(org: Organization, name: str, parent: Folder | None, exclude: int | None) -> None:
    with tenant_context(org):
        siblings = Folder.objects.filter(parent=parent, name__iexact=name)
        if exclude:
            siblings = siblings.exclude(pk=exclude)
        if siblings.exists():
            raise VideoError("duplicate_name", "A folder with this name already exists here.", 409)


def create_folder(org: Organization, name: str, parent: Folder | None) -> Folder:
    name = _check_name(name)
    if parent is not None and len(parent.path()) >= Folder.MAX_DEPTH:
        raise VideoError("too_deep", f"Folders can be nested {Folder.MAX_DEPTH} levels deep.")
    _check_unique(org, name, parent, None)
    with tenant_context(org):
        return Folder.objects.create(name=name, parent=parent)


def update_folder(folder: Folder, data: dict[str, Any]) -> Folder:
    name = _check_name(data["name"]) if "name" in data else folder.name
    parent = data.get("parent", folder.parent)
    if parent is not None and (parent.pk == folder.pk or folder in parent.ancestors()):
        raise VideoError("invalid_parent", "A folder cannot move inside itself.")
    if parent is not None and len(parent.path()) + _subtree_depth(folder) > Folder.MAX_DEPTH:
        raise VideoError("too_deep", f"Folders can be nested {Folder.MAX_DEPTH} levels deep.")
    _check_unique(folder.organization, name, parent, folder.pk)
    folder.name, folder.parent = name, parent
    folder.save(update_fields=["name", "parent"])
    return folder


def _subtree_depth(folder: Folder) -> int:
    children = list(folder.children.all())
    return 1 + max((_subtree_depth(c) for c in children), default=0)


def delete_folder(folder: Folder) -> None:
    if folder.children.exists() or folder.videos.filter(deleted_at=None).exists():
        raise VideoError(
            "folder_not_empty", "Move or delete what is inside this folder first.", status=409
        )
    folder.delete()


# ----------------------------------------------------------------------------- files


def files_summary(video: Video) -> dict[str, Any]:
    """Everything stored for the current version, for the drawer's Files tab."""
    renditions = list(video.renditions.filter(version=video.version))
    files = list(video.files.filter(version=video.version))
    packages = []
    for package in ("hls", "dash"):
        rows = [r for r in renditions if r.package == package]
        if rows:
            packages.append(
                {
                    "package": package,
                    "renditions": rows,
                    "total_bytes": sum(r.size_bytes for r in rows),
                }
            )
    return {
        "total_bytes": max(video.storage_bytes, video.source_size),
        "original": next((f for f in files if f.kind == FileKind.SOURCE), None),
        "packages": packages,
        "posters": [f for f in files if f.kind == FileKind.POSTER],
        "sprites": [f for f in files if f.kind in {FileKind.SPRITE, FileKind.SPRITE_VTT}],
        "download_enabled": False,
    }


# ----------------------------------------------------------------------------- public API helpers


def set_params(video: Video, params: dict[str, str]) -> Video:
    """Replace the video's custom key/value metadata (validated by the caller)."""
    Video.unscoped.filter(pk=video.pk).update(params=params)
    video.params = params
    signals.video_updated.send(sender=Video, video=video)
    return video


def set_tags(videos: Iterable[Video], names: Iterable[str], *, replace: bool) -> int:
    """Add ``names`` to each video, or (``replace``) make them its only tags."""
    videos = list(videos)
    if not videos:
        return 0
    names = list(names)
    if replace:
        tags = resolve_tags(videos[0].organization, names)
        for video in videos:
            video.tags.set(tags)
    else:
        add_tags(videos, names)
    for video in videos:
        signals.video_updated.send(sender=Video, video=video)
    return len(videos)


def delete_poster_file(video: Video, media: MediaFile) -> None:
    """Delete one stored poster image. The poster in use (any of its widths) stays."""
    current = video.poster
    if current is not None and media.key.rsplit("_", 1)[0] == current.key.rsplit("_", 1)[0]:
        raise VideoError(
            "poster_in_use", "This is the video's current poster. Set another one first.", 409
        )
    storage.delete_keys(media.bucket, [media.key])
    media.delete()
