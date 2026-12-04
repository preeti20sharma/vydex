"""Shapes of the public API (``/v1/``) for videos, folders, tags, files and params.

``ApiVideoSerializer`` is also the payload of every ``video:*`` webhook, so the API and webhooks
describe a video the same way.
"""

from __future__ import annotations

import re
from typing import Any

from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from . import storage
from .models import FileKind, MediaFile, Subtitle, Video, VideoStatus

MB = 1024 * 1024
PARAM_KEY = re.compile(r"^[A-Za-z0-9_.:-]{1,64}$")
MAX_PARAMS = 50
MAX_PARAM_VALUE = 1024
FILE_KINDS = ["poster", "subtitle"]


def _mb(size: int) -> float:
    return round(size / MB, 2)


def poster_set(video: Video) -> list[MediaFile]:
    """Every width of the current poster, largest first."""
    poster = video.poster
    if poster is None:
        return []
    stem = poster.key.rsplit("_", 1)[0]
    files = getattr(video, "poster_files", None)
    if files is None:
        files = list(MediaFile.unscoped.filter(video_id=video.pk, kind=FileKind.POSTER))
    same = [f for f in files if f.key.rsplit("_", 1)[0] == stem] or [poster]
    return sorted(same, key=lambda f: -(f.width or 0))


class ApiFolderRefSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    name = serializers.CharField()


class ApiPosterSerializer(serializers.Serializer):
    url = serializers.CharField(help_text="Signed URL, valid for an hour")
    width = serializers.IntegerField(allow_null=True)
    height = serializers.IntegerField(allow_null=True)


class ApiVideoErrorSerializer(serializers.Serializer):
    code = serializers.CharField()
    message = serializers.CharField()


class ApiVideoSerializer(serializers.Serializer):
    id = serializers.CharField(source="public_id", help_text="32-character video id")
    title = serializers.CharField()
    description = serializers.CharField()
    status = serializers.ChoiceField(choices=VideoStatus.choices)
    progress = serializers.IntegerField(help_text="Processing progress, 0 to 100")
    upload_time = serializers.SerializerMethodField(help_text="Unix seconds, when created")
    length = serializers.FloatField(
        source="duration", allow_null=True, help_text="Duration in seconds"
    )
    tags = serializers.SerializerMethodField()
    totalSizeMb = serializers.SerializerMethodField(help_text="Source plus every rendition")
    originalSizeMb = serializers.SerializerMethodField()
    posters = serializers.SerializerMethodField()
    folderId = serializers.IntegerField(source="folder_id", allow_null=True)
    folderPath = serializers.SerializerMethodField(help_text="Root first")
    error = serializers.SerializerMethodField(help_text="Set when status is failed")

    def get_upload_time(self, video: Video) -> int:
        return int(video.created_at.timestamp())

    @extend_schema_field(serializers.ListField(child=serializers.CharField()))
    def get_tags(self, video: Video) -> list[str]:
        return sorted((t.name for t in video.tags.all()), key=str.lower)

    def get_totalSizeMb(self, video: Video) -> float:
        return _mb(max(video.storage_bytes, video.source_size))

    def get_originalSizeMb(self, video: Video) -> float:
        return _mb(video.source_size)

    @extend_schema_field(ApiPosterSerializer(many=True))
    def get_posters(self, video: Video) -> list[dict[str, Any]]:
        return [
            {
                "url": storage.presigned_get(f.bucket, f.key, public=True),
                "width": f.width,
                "height": f.height,
            }
            for f in poster_set(video)
        ]

    @extend_schema_field(ApiFolderRefSerializer(many=True))
    def get_folderPath(self, video: Video) -> list[dict[str, Any]]:
        if video.folder is None:
            return []
        return [{"id": f.pk, "name": f.name} for f in video.folder.path()]

    @extend_schema_field(ApiVideoErrorSerializer(allow_null=True))
    def get_error(self, video: Video) -> dict[str, str] | None:
        if video.status != "failed":
            return None
        return {"code": video.error_code or "processing_failed", "message": video.error_message}


class ApiVideoPageSerializer(serializers.Serializer):
    count = serializers.IntegerField(help_text="Videos matching the filters")
    page = serializers.IntegerField()
    limit = serializers.IntegerField()
    rows = ApiVideoSerializer(many=True)


# ----------------------------------------------------------------------------- uploads


class ApiCreateUploadSerializer(serializers.Serializer):
    title = serializers.CharField(max_length=255, required=False, allow_blank=True)
    folderId = serializers.IntegerField(required=False, allow_null=True)
    filename = serializers.CharField(
        max_length=255, help_text="Original file name; its extension must be a video type"
    )
    size = serializers.IntegerField(min_value=1, help_text="File size in bytes")
    contentType = serializers.CharField(max_length=100, required=False, allow_blank=True)


class ApiUploadPartSerializer(serializers.Serializer):
    partNumber = serializers.IntegerField()
    url = serializers.CharField(help_text="PUT this part's bytes here")


class ApiUploadPolicySerializer(serializers.Serializer):
    uploadId = serializers.CharField()
    partSize = serializers.IntegerField(help_text="Bytes per part; the last part may be smaller")
    partCount = serializers.IntegerField()
    expiresIn = serializers.IntegerField(help_text="Seconds the part URLs stay valid")
    parts = ApiUploadPartSerializer(many=True)
    completeUrl = serializers.CharField(help_text="POST here when every part is uploaded")


class ApiCreatedUploadSerializer(serializers.Serializer):
    video = ApiVideoSerializer()
    upload = ApiUploadPolicySerializer()


class ApiCompletedPartSerializer(serializers.Serializer):
    partNumber = serializers.IntegerField(min_value=1, max_value=10_000)
    etag = serializers.CharField(max_length=200, help_text="The ETag header S3 returned")


class ApiCompleteUploadSerializer(serializers.Serializer):
    parts = ApiCompletedPartSerializer(
        many=True,
        required=False,
        help_text="Optional. Without it the parts already stored are used.",
    )


class ApiImportUrlSerializer(serializers.Serializer):
    url = serializers.URLField(max_length=2000)
    title = serializers.CharField(max_length=255, required=False, allow_blank=True)
    folderId = serializers.IntegerField(required=False, allow_null=True)


# ----------------------------------------------------------------------------- editing


class ApiUpdateVideoSerializer(serializers.Serializer):
    title = serializers.CharField(max_length=255, required=False)
    description = serializers.CharField(
        max_length=5000, required=False, allow_blank=True, trim_whitespace=False
    )
    folderId = serializers.IntegerField(required=False, allow_null=True, help_text="null = root")
    tags = serializers.ListField(
        child=serializers.CharField(max_length=40), required=False, max_length=20
    )

    def validate_title(self, value: str) -> str:
        if not value.strip():
            raise serializers.ValidationError("Give the video a title.")
        return value.strip()


class ApiReplaceVideoSerializer(ApiUpdateVideoSerializer):
    """PUT: fields left out are reset (no description, root folder, no tags)."""

    title = serializers.CharField(max_length=255)


class ApiDeleteResultSerializer(serializers.Serializer):
    count = serializers.IntegerField(help_text="Videos moved to the trash")


class ApiChapterSerializer(serializers.Serializer):
    start = serializers.FloatField(min_value=0, help_text="Seconds from the start")
    title = serializers.CharField(max_length=100)


class ApiChaptersSerializer(serializers.Serializer):
    chapters = ApiChapterSerializer(many=True)


# ----------------------------------------------------------------------------- tags


class ApiTagSerializer(serializers.Serializer):
    name = serializers.CharField()
    videoCount = serializers.IntegerField()


class ApiTagVideosSerializer(serializers.Serializer):
    videos = serializers.ListField(
        child=serializers.CharField(max_length=32), min_length=1, max_length=500
    )
    tags = serializers.ListField(
        child=serializers.CharField(max_length=40), max_length=20, allow_empty=True
    )


class ApiTagResultSerializer(serializers.Serializer):
    count = serializers.IntegerField(help_text="Videos changed")


# ----------------------------------------------------------------------------- folders


class ApiFolderSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    name = serializers.CharField()
    parentId = serializers.IntegerField(source="parent_id", allow_null=True)
    videoCount = serializers.IntegerField(source="video_count", default=0)
    createdAt = serializers.DateTimeField(source="created_at")


class ApiSaveFolderSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=120)
    parentId = serializers.IntegerField(required=False, allow_null=True, help_text="null = root")


class ApiUpdateFolderSerializer(ApiSaveFolderSerializer):
    name = serializers.CharField(max_length=120, required=False)


# ----------------------------------------------------------------------------- files


class ApiFileSerializer(serializers.Serializer):
    """A poster image or a caption track. Ids look like ``poster_12`` or ``subtitle_4``."""

    id = serializers.CharField()
    kind = serializers.ChoiceField(choices=FILE_KINDS)
    name = serializers.CharField()
    size = serializers.IntegerField(allow_null=True, help_text="Bytes (posters)")
    contentType = serializers.CharField(allow_null=True)
    width = serializers.IntegerField(allow_null=True)
    height = serializers.IntegerField(allow_null=True)
    url = serializers.CharField(allow_null=True, help_text="Signed URL (posters)")
    current = serializers.BooleanField(help_text="The poster in use, or the default captions")
    language = serializers.CharField(allow_null=True)
    # "source" shadows Field.source in the DRF stubs; it is the API field name here.
    source = serializers.CharField(  # type: ignore[assignment]
        allow_null=True, help_text="upload, manual or ai (subtitles)"
    )
    status = serializers.CharField(allow_null=True, help_text="ready, processing or failed")
    enabled = serializers.BooleanField(allow_null=True)
    createdAt = serializers.DateTimeField()


class ApiCueSerializer(serializers.Serializer):
    start = serializers.FloatField()
    end = serializers.FloatField()
    text = serializers.CharField()


class ApiFileDetailSerializer(ApiFileSerializer):
    cues = ApiCueSerializer(many=True, allow_null=True, help_text="Caption cues (subtitles)")


class ApiAddFileSerializer(serializers.Serializer):
    """Multipart: ``kind`` plus ``file``. JSON: ``{"kind": "poster", "time": 12.5}`` picks a frame."""

    kind = serializers.ChoiceField(choices=FILE_KINDS)
    file = serializers.FileField(required=False, help_text="JPG/PNG poster, or SRT/WebVTT")
    time = serializers.FloatField(
        required=False, min_value=0, help_text="Poster from the frame at this second"
    )
    language = serializers.CharField(required=False, max_length=35, help_text="Subtitles: en")
    # "label" shadows Field.label in the DRF stubs; it is the API field name here.
    label = serializers.CharField(  # type: ignore[assignment]
        required=False, allow_blank=True, max_length=60
    )

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        if attrs["kind"] == "subtitle":
            if "file" not in attrs:
                raise serializers.ValidationError({"file": "Send an SRT or WebVTT file."})
            if not attrs.get("language"):
                raise serializers.ValidationError({"language": "Give a language code, e.g. en."})
        elif "file" not in attrs and "time" not in attrs:
            raise serializers.ValidationError("Send an image file, or a time to pick a frame.")
        return attrs


def file_row(item: MediaFile | Subtitle, video: Video, detail: bool = False) -> dict[str, Any]:
    if isinstance(item, MediaFile):
        row: dict[str, Any] = {
            "id": f"poster_{item.pk}",
            "kind": "poster",
            "name": item.key.rsplit("/", 1)[-1],
            "size": item.size_bytes,
            "contentType": item.content_type or None,
            "width": item.width,
            "height": item.height,
            "url": storage.presigned_get(item.bucket, item.key, public=True),
            "current": item.pk in {f.pk for f in poster_set(video)},
            "language": None,
            "source": None,
            "status": None,
            "enabled": None,
            "createdAt": item.created_at,
        }
        if detail:
            row["cues"] = None
        return row
    row = {
        "id": f"subtitle_{item.pk}",
        "kind": "subtitle",
        "name": item.label,
        "size": None,
        "contentType": "text/vtt",
        "width": None,
        "height": None,
        "url": None,
        "current": item.is_default,
        "language": item.language,
        "source": item.source,
        "status": item.status,
        "enabled": item.enabled,
        "createdAt": item.created_at,
    }
    if detail:
        row["cues"] = item.cues or []
    return row


# ----------------------------------------------------------------------------- params


def validate_params(changes: Any, current: dict[str, str]) -> dict[str, str]:
    """Merge ``changes`` into ``current``: a string sets a key, null removes it."""
    if not isinstance(changes, dict):
        raise serializers.ValidationError({"params": "Send an object of key/value pairs."})
    merged = dict(current)
    for key, value in changes.items():
        if not PARAM_KEY.match(str(key)):
            raise serializers.ValidationError(
                {"params": f"“{key}”: keys are 1 to 64 letters, digits, or _ . : -"}
            )
        if value is None:
            merged.pop(key, None)
            continue
        if isinstance(value, bool) or not isinstance(value, str | int | float):
            raise serializers.ValidationError(
                {"params": f"“{key}”: values are strings (or numbers, stored as strings)."}
            )
        text = str(value)
        if len(text) > MAX_PARAM_VALUE:
            raise serializers.ValidationError(
                {"params": f"“{key}”: values can be up to {MAX_PARAM_VALUE} characters."}
            )
        merged[key] = text
    if len(merged) > MAX_PARAMS:
        raise serializers.ValidationError({"params": f"Up to {MAX_PARAMS} params per video."})
    return merged


class ApiParamsSerializer(serializers.Serializer):
    params = serializers.DictField(
        child=serializers.CharField(allow_null=True),
        help_text="Key/value strings. On POST, null removes a key; keys you leave out are kept.",
    )
