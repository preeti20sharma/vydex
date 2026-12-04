from __future__ import annotations

from typing import Any

from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from . import storage
from .models import Folder, MediaFile, Rendition, Video

ENCRYPTION_LABEL = "Encrypted (AES-128 HLS, ClearKey DASH)"
DRM_LABEL = "DRM (Widevine, PlayReady, FairPlay)"


def _media_url(media: MediaFile | None) -> str | None:
    if media is None:
        return None
    return storage.presigned_get(media.bucket, media.key, public=True)


def poster_variant(video: Video, width: int) -> MediaFile | None:
    """The poster in the requested width, or the closest one we have."""
    poster = video.poster
    if poster is None:
        return None
    stem = poster.key.rsplit("_", 1)[0]
    siblings = [
        f
        for f in getattr(video, "poster_files", None) or video.files.filter(kind="poster")
        if f.key.rsplit("_", 1)[0] == stem
    ]
    if not siblings:
        return poster
    return min(siblings, key=lambda f: abs((f.width or 0) - width))


class TagListField(serializers.ListField):
    child = serializers.CharField(max_length=40)


class FolderRefSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    name = serializers.CharField()


class VideoSerializer(serializers.ModelSerializer):
    id = serializers.CharField(source="public_id", read_only=True)
    folder = serializers.IntegerField(source="folder_id", allow_null=True, read_only=True)
    tags = serializers.SerializerMethodField()
    thumbnail_url = serializers.SerializerMethodField()
    poster_url = serializers.SerializerMethodField()
    created_by = serializers.SerializerMethodField()
    purge_after = serializers.DateTimeField(read_only=True, allow_null=True)
    encryption = serializers.SerializerMethodField()

    class Meta:
        model = Video
        fields: tuple[str, ...] = (
            "id",
            "title",
            "description",
            "status",
            "progress",
            "error_code",
            "error_message",
            "folder",
            "tags",
            "duration",
            "width",
            "height",
            "source_filename",
            "source_size",
            "storage_bytes",
            "thumbnail_url",
            "poster_url",
            "encryption",
            "created_by",
            "created_at",
            "uploaded_at",
            "ready_at",
            "deleted_at",
            "purge_after",
        )
        read_only_fields: tuple[str, ...] = fields

    @extend_schema_field(serializers.ListField(child=serializers.CharField()))
    def get_tags(self, obj: Video) -> list[str]:
        return sorted((t.name for t in obj.tags.all()), key=str.lower)

    @extend_schema_field(serializers.CharField(allow_null=True))
    def get_thumbnail_url(self, obj: Video) -> str | None:
        return _media_url(poster_variant(obj, 640))

    @extend_schema_field(serializers.CharField(allow_null=True))
    def get_poster_url(self, obj: Video) -> str | None:
        return _media_url(obj.poster)

    @extend_schema_field(serializers.CharField(allow_null=True))
    def get_created_by(self, obj: Video) -> str | None:
        user = obj.created_by
        return (user.full_name or user.email) if user else None

    def get_encryption(self, obj: Video) -> str:
        """How the current version is packaged: the Encrypted tier, or DRM keys from the
        provider (``apps.license.providers``). The library annotates ``drm_packaged``."""
        packaged = getattr(obj, "drm_packaged", None)
        if packaged is None:
            from apps.license.models import ContentKey
            from apps.license.providers import DRM_WRAPPING

            packaged = ContentKey.unscoped.filter(
                video=obj, version=obj.version, wrapping=DRM_WRAPPING
            ).exists()
        return DRM_LABEL if packaged else ENCRYPTION_LABEL


class VideoPageSerializer(serializers.Serializer):
    count = serializers.IntegerField()
    next = serializers.CharField(allow_null=True)
    previous = serializers.CharField(allow_null=True)
    results = VideoSerializer(many=True)


class VideoDetailSerializer(VideoSerializer):
    folder_path = serializers.SerializerMethodField()

    class Meta(VideoSerializer.Meta):
        fields = (
            *VideoSerializer.Meta.fields,
            "folder_path",
            "fps",
            "video_codec",
            "audio_codec",
            "has_audio",
            "version",
        )
        read_only_fields = fields

    @extend_schema_field(FolderRefSerializer(many=True))
    def get_folder_path(self, obj: Video) -> list[dict[str, Any]]:
        if obj.folder is None:
            return []
        return [{"id": f.pk, "name": f.name} for f in obj.folder.path()]


@extend_schema_field(OpenApiTypes.INT)
class _FolderField(serializers.PrimaryKeyRelatedField):
    def get_queryset(self) -> Any:
        return Folder.objects.all()  # tenant-scoped by the active organization


class UpdateVideoSerializer(serializers.Serializer):
    title = serializers.CharField(max_length=255, required=False)
    description = serializers.CharField(
        max_length=5000, required=False, allow_blank=True, trim_whitespace=False
    )
    folder = _FolderField(required=False, allow_null=True)
    tags = TagListField(required=False, max_length=20)

    def validate_title(self, value: str) -> str:
        if not value.strip():
            raise serializers.ValidationError("Give the video a title.")
        return value.strip()


class CreateUploadSerializer(serializers.Serializer):
    filename = serializers.CharField(max_length=255)
    size = serializers.IntegerField(min_value=1)
    content_type = serializers.CharField(max_length=100, required=False, allow_blank=True)
    title = serializers.CharField(max_length=255, required=False, allow_blank=True)
    folder = _FolderField(required=False, allow_null=True)


class UploadSessionSerializer(serializers.Serializer):
    key = serializers.CharField()
    upload_id = serializers.CharField()
    part_size = serializers.IntegerField()


class CreatedUploadSerializer(serializers.Serializer):
    video = VideoSerializer()
    upload = UploadSessionSerializer()


class SignPartsSerializer(serializers.Serializer):
    part_numbers = serializers.ListField(
        child=serializers.IntegerField(min_value=1, max_value=10_000), min_length=1, max_length=100
    )


class SignedPartSerializer(serializers.Serializer):
    part_number = serializers.IntegerField()
    url = serializers.CharField()


class UploadedPartSerializer(serializers.Serializer):
    part_number = serializers.IntegerField()
    size = serializers.IntegerField()
    etag = serializers.CharField()


class CompletePartSerializer(serializers.Serializer):
    part_number = serializers.IntegerField(min_value=1, max_value=10_000)
    etag = serializers.CharField(max_length=200)


class CompleteUploadSerializer(serializers.Serializer):
    parts = CompletePartSerializer(many=True, allow_empty=False)

    def validate_parts(self, value: list[dict[str, Any]]) -> list[dict[str, Any]]:
        if len(value) > 10_000:
            raise serializers.ValidationError("An upload has at most 10,000 parts.")
        return value


class ImportUrlSerializer(serializers.Serializer):
    url = serializers.URLField(max_length=2000)
    title = serializers.CharField(max_length=255, required=False, allow_blank=True)
    folder = _FolderField(required=False, allow_null=True)


class BulkActionSerializer(serializers.Serializer):
    ACTIONS = ("move", "tag", "untag", "trash", "restore", "purge")

    ids = serializers.ListField(child=serializers.CharField(max_length=32), min_length=1)
    action = serializers.ChoiceField(choices=ACTIONS)
    folder = _FolderField(required=False, allow_null=True)
    tags = TagListField(required=False)

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        if len(attrs["ids"]) > 500:
            raise serializers.ValidationError({"ids": "Up to 500 videos at a time."})
        if attrs["action"] == "move" and "folder" not in attrs:
            raise serializers.ValidationError({"folder": "Pick a folder, or null for the root."})
        if attrs["action"] in {"tag", "untag"} and not attrs.get("tags"):
            raise serializers.ValidationError({"tags": "Give at least one tag."})
        return attrs


class BulkResultSerializer(serializers.Serializer):
    count = serializers.IntegerField()


class SwapSerializer(serializers.Serializer):
    a = serializers.CharField(max_length=32)
    b = serializers.CharField(max_length=32)


class SwapResultSerializer(serializers.Serializer):
    a = VideoSerializer()
    b = VideoSerializer()


class PosterFrameSerializer(serializers.Serializer):
    time = serializers.FloatField(min_value=0)


class PosterUploadSerializer(serializers.Serializer):
    file = serializers.ImageField()


class RenditionSerializer(serializers.ModelSerializer):
    class Meta:
        model = Rendition
        fields = ("kind", "width", "height", "bitrate", "codecs", "size_bytes")
        read_only_fields = fields


class PackageSerializer(serializers.Serializer):
    package = serializers.ChoiceField(choices=["hls", "dash"])
    display_name = serializers.SerializerMethodField()
    renditions = RenditionSerializer(many=True)
    total_bytes = serializers.IntegerField()

    def get_display_name(self, obj: dict[str, Any]) -> str:
        return {"hls": "HLS, AES-128", "dash": "DASH, ClearKey"}[obj["package"]]


class MediaFileSerializer(serializers.ModelSerializer):
    name = serializers.SerializerMethodField()

    class Meta:
        model = MediaFile
        fields = ("id", "kind", "name", "size_bytes", "content_type", "width", "height", "custom")
        read_only_fields = fields

    def get_name(self, obj: MediaFile) -> str:
        return obj.key.rsplit("/", 1)[-1]


class FilesSerializer(serializers.Serializer):
    total_bytes = serializers.IntegerField()
    original = MediaFileSerializer(allow_null=True)
    packages = PackageSerializer(many=True)
    posters = MediaFileSerializer(many=True)
    sprites = MediaFileSerializer(many=True)
    download_enabled = serializers.BooleanField()


class FolderSerializer(serializers.ModelSerializer):
    parent = _FolderField(required=False, allow_null=True)  # type: ignore[assignment]
    video_count = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = Folder
        fields = ("id", "name", "parent", "video_count", "created_at")
        read_only_fields = ("id", "video_count", "created_at")


class TagSerializer(serializers.Serializer):
    name = serializers.CharField()
    video_count = serializers.IntegerField()
