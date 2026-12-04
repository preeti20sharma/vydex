"""Dashboard video library API under /api/app/.

Uploads go straight from the browser to object storage with presigned multipart URLs; these
endpoints only start, sign, list and complete them. Processing progress arrives over the
notifications WebSocket as ``video.progress`` events.
"""

from __future__ import annotations

from datetime import datetime, time
from typing import Any, cast

from django.db.models import Count, Exists, OuterRef, Prefetch, Q, QuerySet
from django.http import Http404
from django.utils import timezone
from django.utils.dateparse import parse_date
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import serializers, status
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import BasePermission, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import Organization, User
from apps.core.pagination import DefaultPagination
from apps.core.permissions import HasActiveOrganization, requires
from apps.core.roles import Capability
from apps.license.models import ContentKey
from apps.license.providers import DRM_WRAPPING

from . import services
from .models import FileKind, Folder, MediaFile, Tag, Video
from .serializers import (
    BulkActionSerializer,
    BulkResultSerializer,
    CompleteUploadSerializer,
    CreatedUploadSerializer,
    CreateUploadSerializer,
    FilesSerializer,
    FolderSerializer,
    ImportUrlSerializer,
    PosterFrameSerializer,
    PosterUploadSerializer,
    SignedPartSerializer,
    SignPartsSerializer,
    SwapResultSerializer,
    SwapSerializer,
    TagSerializer,
    UpdateVideoSerializer,
    UploadedPartSerializer,
    VideoDetailSerializer,
    VideoPageSerializer,
    VideoSerializer,
)

Perms = list[type[BasePermission]]
BASE: Perms = [IsAuthenticated, HasActiveOrganization]
VIEW: Perms = [*BASE, requires(Capability.VIEW_CONTENT)]
UPLOAD: Perms = [*BASE, requires(Capability.UPLOAD)]
EDIT: Perms = [*BASE, requires(Capability.EDIT_CONTENT)]
DELETE: Perms = [*BASE, requires(Capability.DELETE_CONTENT)]

SORTS = {
    "newest": ("-created_at", "-pk"),
    "oldest": ("created_at", "pk"),
    "name": ("title", "pk"),
    "-name": ("-title", "-pk"),
    "size": ("-storage_bytes", "-source_size", "-pk"),
}


def _org(request: Request) -> Organization:
    return cast(Organization, request.organization)  # type: ignore[attr-defined]


def _user(request: Request) -> User:
    return cast(User, request.user)


def _error(exc: services.VideoError) -> Response:
    return Response({"code": exc.code, "message": exc.message}, status=exc.status)


def library() -> QuerySet[Video]:
    drm_keys = ContentKey.unscoped.filter(
        video=OuterRef("pk"), version=OuterRef("version"), wrapping=DRM_WRAPPING
    )
    return (
        Video.objects.select_related("poster", "created_by", "folder")
        .prefetch_related(
            "tags",
            Prefetch(
                "files",
                queryset=MediaFile.objects.filter(kind=FileKind.POSTER),
                to_attr="poster_files",
            ),
        )
        .annotate(drm_packaged=Exists(drm_keys))
    )


def get_video(public_id: str, *, include_trash: bool = False) -> Video:
    qs = library()
    if not include_trash:
        qs = qs.filter(deleted_at=None)
    video = qs.filter(public_id=public_id).first()
    if video is None:
        raise Http404
    return video


def _day(value: str | None, end: bool = False) -> datetime | None:
    day = parse_date(value) if value else None
    if day is None:
        return None
    return timezone.make_aware(datetime.combine(day, time.max if end else time.min))


# ----------------------------------------------------------------------------- videos


class VideoListView(APIView):
    permission_classes = VIEW

    @extend_schema(
        parameters=[
            OpenApiParameter("q", str, description="Title contains, or an exact video id"),
            OpenApiParameter("folder", str, description="Folder id, or 'root'"),
            OpenApiParameter("tag", str),
            OpenApiParameter("status", str, description="Comma-separated statuses"),
            OpenApiParameter("sort", str, enum=list(SORTS)),
            OpenApiParameter("from", OpenApiTypes.DATE),
            OpenApiParameter("to", OpenApiTypes.DATE),
            OpenApiParameter("trash", bool),
            OpenApiParameter("page", int),
            OpenApiParameter("limit", int),
        ],
        responses=VideoPageSerializer,
        operation_id="videos_list",
    )
    def get(self, request: Request) -> Response:
        params = request.query_params
        qs = library()
        qs = qs.exclude(deleted_at=None) if params.get("trash") in {"1", "true"} else qs.alive()  # type: ignore[attr-defined]
        if q := params.get("q", "").strip():
            qs = qs.filter(Q(title__icontains=q) | Q(public_id=q.lower()))
        folder = params.get("folder")
        if folder == "root":
            qs = qs.filter(folder=None)
        elif folder and folder.isdigit():
            qs = qs.filter(folder_id=int(folder))
        if tag := params.get("tag"):
            qs = qs.filter(tags__name__iexact=tag)
        if statuses := [s for s in params.get("status", "").split(",") if s]:
            qs = qs.filter(status__in=statuses)
        if start := _day(params.get("from")):
            qs = qs.filter(created_at__gte=start)
        if end := _day(params.get("to"), end=True):
            qs = qs.filter(created_at__lte=end)
        qs = qs.order_by(*SORTS.get(params.get("sort", "newest"), SORTS["newest"])).distinct()

        paginator = DefaultPagination()
        page = paginator.paginate_queryset(qs, request, view=self)
        return paginator.get_paginated_response(VideoSerializer(page, many=True).data)


class VideoView(APIView):
    def get_permissions(self) -> list[Any]:
        perms = {"GET": VIEW, "PATCH": EDIT, "DELETE": DELETE}.get(self.request.method or "", VIEW)
        return [p() for p in perms]

    @extend_schema(responses=VideoDetailSerializer)
    def get(self, request: Request, video_id: str) -> Response:
        video = get_video(video_id, include_trash=True)
        return Response(VideoDetailSerializer(video).data)

    @extend_schema(request=UpdateVideoSerializer, responses=VideoDetailSerializer)
    def patch(self, request: Request, video_id: str) -> Response:
        video = get_video(video_id)
        serializer = UpdateVideoSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        try:
            services.update_video(video, dict(serializer.validated_data))
        except services.VideoError as exc:
            return _error(exc)
        return Response(VideoDetailSerializer(get_video(video_id)).data)

    @extend_schema(
        parameters=[OpenApiParameter("permanent", bool, description="Delete from the trash")],
        responses={204: None},
    )
    def delete(self, request: Request, video_id: str) -> Response:
        video = get_video(video_id, include_trash=True)
        if request.query_params.get("permanent") in {"1", "true"}:
            if not video.is_deleted:
                return Response(
                    {"code": "not_in_trash", "message": "Move the video to the trash first."},
                    status=status.HTTP_409_CONFLICT,
                )
            services.purge(video, _user(request), request)
        else:
            services.trash([video], _user(request), request)
        return Response(status=status.HTTP_204_NO_CONTENT)


class RestoreVideoView(APIView):
    permission_classes = DELETE

    @extend_schema(request=None, responses=VideoSerializer)
    def post(self, request: Request, video_id: str) -> Response:
        video = get_video(video_id, include_trash=True)
        try:
            services.restore([video], _user(request), request)
        except services.VideoError as exc:
            return _error(exc)
        return Response(VideoSerializer(get_video(video_id)).data)


class RetryVideoView(APIView):
    permission_classes = EDIT

    @extend_schema(request=None, responses=VideoSerializer)
    def post(self, request: Request, video_id: str) -> Response:
        try:
            services.retry(get_video(video_id))
        except services.VideoError as exc:
            return _error(exc)
        return Response(VideoSerializer(get_video(video_id)).data)


class OriginalLinkSerializer(serializers.Serializer):
    url = serializers.URLField()
    filename = serializers.CharField()
    expires_in = serializers.IntegerField(help_text="Seconds the link works.")


ORIGINAL_LINK_SECONDS = 300


class OriginalDownloadView(APIView):
    """A 5-minute link to the uploaded original, while original-file downloads are switched on
    (Security, Advanced: 24 hours at a time). Every link is audit-logged."""

    permission_classes = EDIT

    @extend_schema(request=None, responses=OriginalLinkSerializer)
    def post(self, request: Request, video_id: str) -> Response:
        from apps.analytics.security import original_download_enabled
        from apps.core import audit

        from . import storage

        video = get_video(video_id)
        org = cast(Organization, request.organization)  # type: ignore[attr-defined]
        if not original_download_enabled(org.pk):
            return Response(
                {
                    "code": "original_download_disabled",
                    "message": "Turn on original-file downloads under Security, Advanced first.",
                },
                status=status.HTTP_403_FORBIDDEN,
            )
        bucket = storage.source_bucket()
        if not video.source_key or storage.head(bucket, video.source_key) is None:
            return Response(
                {"code": "original_unavailable", "message": "The original file is not stored."},
                status=status.HTTP_404_NOT_FOUND,
            )
        filename = video.source_filename or f"{video.public_id}.mp4"
        url = storage.presigned_get(
            bucket, video.source_key, ORIGINAL_LINK_SECONDS, public=True, filename=filename
        )
        audit.record(
            organization=org,
            actor=cast(User, request.user),
            action="video.original_downloaded",
            target=video,
            request=request,
            video=video.public_id,
        )
        return Response(
            OriginalLinkSerializer(
                {"url": url, "filename": filename, "expires_in": ORIGINAL_LINK_SECONDS}
            ).data
        )


class VideoFilesView(APIView):
    permission_classes = VIEW

    @extend_schema(responses=FilesSerializer)
    def get(self, request: Request, video_id: str) -> Response:
        video = get_video(video_id, include_trash=True)
        return Response(FilesSerializer(services.files_summary(video)).data)


class PosterView(APIView):
    permission_classes = EDIT
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    @extend_schema(
        request={
            "multipart/form-data": PosterUploadSerializer,
            "application/json": PosterFrameSerializer,
        },
        responses={200: VideoDetailSerializer, 202: VideoDetailSerializer},
        description="Upload a JPG or PNG (multipart `file`), or pick a frame (JSON `time` in seconds).",
    )
    def post(self, request: Request, video_id: str) -> Response:
        video = get_video(video_id)
        try:
            if "file" in request.FILES:
                services.upload_poster(video, request.FILES["file"])
                return Response(VideoDetailSerializer(get_video(video_id)).data)
            frame = PosterFrameSerializer(data=request.data)
            frame.is_valid(raise_exception=True)
            services.poster_from_frame(video, frame.validated_data["time"])
        except services.VideoError as exc:
            return _error(exc)
        return Response(VideoDetailSerializer(video).data, status=status.HTTP_202_ACCEPTED)


class BulkVideosView(APIView):
    def get_permissions(self) -> list[Any]:
        action = (self.request.data or {}).get("action") if self.request.method == "POST" else None
        perms = DELETE if action in {"trash", "restore", "purge"} else EDIT
        return [p() for p in perms]

    @extend_schema(request=BulkActionSerializer, responses=BulkResultSerializer)
    def post(self, request: Request) -> Response:
        serializer = BulkActionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        videos = list(library().filter(public_id__in=data["ids"]))
        alive = [v for v in videos if not v.is_deleted]
        try:
            match data["action"]:
                case "move":
                    count = services.move(alive, data["folder"])
                case "tag":
                    services.add_tags(alive, data["tags"])
                    count = len(alive)
                case "untag":
                    services.remove_tags(alive, data["tags"])
                    count = len(alive)
                case "trash":
                    count = services.trash(alive, _user(request), request)
                case "restore":
                    count = services.restore(videos, _user(request), request)
                case "purge":
                    trashed = [v for v in videos if v.is_deleted]
                    for video in trashed:
                        services.purge(video, _user(request), request)
                    count = len(trashed)
        except services.VideoError as exc:
            return _error(exc)
        return Response({"count": count})


class SwapIdsView(APIView):
    permission_classes = EDIT

    @extend_schema(request=SwapSerializer, responses=SwapResultSerializer)
    def post(self, request: Request) -> Response:
        serializer = SwapSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        a = get_video(serializer.validated_data["a"])
        b = get_video(serializer.validated_data["b"])
        try:
            services.swap_ids(a, b, _user(request), request)
        except services.VideoError as exc:
            return _error(exc)
        return Response(
            {
                "a": VideoSerializer(get_video(a.public_id)).data,
                "b": VideoSerializer(get_video(b.public_id)).data,
            }
        )


# ----------------------------------------------------------------------------- uploads


class UploadsView(APIView):
    permission_classes = UPLOAD

    @extend_schema(
        request=CreateUploadSerializer,
        responses={201: CreatedUploadSerializer},
        description="Create a video and an S3 multipart upload for its source file.",
    )
    def post(self, request: Request) -> Response:
        serializer = CreateUploadSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        try:
            video, part_size = services.create_upload(
                _org(request),
                _user(request),
                filename=data["filename"],
                size=data["size"],
                content_type=data.get("content_type", ""),
                title=data.get("title", ""),
                folder=data.get("folder"),
            )
        except services.VideoError as exc:
            return _error(exc)
        body = {
            "video": VideoSerializer(get_video(video.public_id)).data,
            "upload": {
                "key": video.source_key,
                "upload_id": video.upload_id,
                "part_size": part_size,
            },
        }
        return Response(body, status=status.HTTP_201_CREATED)


class UploadView(APIView):
    permission_classes = UPLOAD

    @extend_schema(responses={204: None}, description="Abort the upload and discard the video.")
    def delete(self, request: Request, video_id: str) -> Response:
        try:
            services.abort_upload(get_video(video_id))
        except services.VideoError as exc:
            return _error(exc)
        return Response(status=status.HTTP_204_NO_CONTENT)


class UploadPartsView(APIView):
    permission_classes = UPLOAD

    @extend_schema(
        responses=UploadedPartSerializer(many=True), description="Parts already stored, to resume."
    )
    def get(self, request: Request, video_id: str) -> Response:
        try:
            parts = services.upload_parts(get_video(video_id))
        except services.VideoError as exc:
            return _error(exc)
        return Response(
            [{"part_number": p["PartNumber"], "size": p["Size"], "etag": p["ETag"]} for p in parts]
        )

    @extend_schema(request=SignPartsSerializer, responses=SignedPartSerializer(many=True))
    def post(self, request: Request, video_id: str) -> Response:
        serializer = SignPartsSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            urls = services.sign_parts(
                get_video(video_id), serializer.validated_data["part_numbers"]
            )
        except services.VideoError as exc:
            return _error(exc)
        return Response([{"part_number": n, "url": u} for n, u in urls.items()])


class CompleteUploadView(APIView):
    permission_classes = UPLOAD

    @extend_schema(request=CompleteUploadSerializer, responses=VideoSerializer)
    def post(self, request: Request, video_id: str) -> Response:
        serializer = CompleteUploadSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        parts = [
            {"PartNumber": p["part_number"], "ETag": p["etag"]}
            for p in serializer.validated_data["parts"]
        ]
        try:
            services.complete_upload(get_video(video_id), parts)
        except services.VideoError as exc:
            return _error(exc)
        return Response(VideoSerializer(get_video(video_id)).data)


class ImportUrlView(APIView):
    permission_classes = UPLOAD

    @extend_schema(request=ImportUrlSerializer, responses={201: VideoSerializer})
    def post(self, request: Request) -> Response:
        serializer = ImportUrlSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        try:
            video = services.import_url(
                _org(request),
                _user(request),
                url=data["url"],
                title=data.get("title", ""),
                folder=data.get("folder"),
            )
        except services.VideoError as exc:
            return _error(exc)
        return Response(VideoSerializer(get_video(video.public_id)).data, status=201)


# ----------------------------------------------------------------------------- folders and tags


def folders() -> QuerySet[Folder]:
    return Folder.objects.annotate(
        video_count=Count("videos", filter=Q(videos__deleted_at=None))
    ).order_by("name")


class FoldersView(APIView):
    def get_permissions(self) -> list[Any]:
        return [p() for p in (EDIT if self.request.method == "POST" else VIEW)]

    @extend_schema(responses=FolderSerializer(many=True))
    def get(self, request: Request) -> Response:
        return Response(FolderSerializer(folders(), many=True).data)

    @extend_schema(request=FolderSerializer, responses={201: FolderSerializer})
    def post(self, request: Request) -> Response:
        serializer = FolderSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            folder = services.create_folder(
                _org(request),
                serializer.validated_data["name"],
                serializer.validated_data.get("parent"),
            )
        except services.VideoError as exc:
            return _error(exc)
        return Response(FolderSerializer(folders().get(pk=folder.pk)).data, status=201)


class FolderView(APIView):
    permission_classes = EDIT

    def _get(self, pk: int) -> Folder:
        folder = Folder.objects.filter(pk=pk).first()
        if folder is None:
            raise Http404
        return folder

    @extend_schema(request=FolderSerializer, responses=FolderSerializer)
    def patch(self, request: Request, pk: int) -> Response:
        folder = self._get(pk)
        serializer = FolderSerializer(folder, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        try:
            services.update_folder(folder, dict(serializer.validated_data))
        except services.VideoError as exc:
            return _error(exc)
        return Response(FolderSerializer(folders().get(pk=pk)).data)

    @extend_schema(responses={204: None})
    def delete(self, request: Request, pk: int) -> Response:
        try:
            services.delete_folder(self._get(pk))
        except services.VideoError as exc:
            return _error(exc)
        return Response(status=status.HTTP_204_NO_CONTENT)


class TagsView(APIView):
    permission_classes = VIEW

    @extend_schema(responses=TagSerializer(many=True))
    def get(self, request: Request) -> Response:
        tags = Tag.objects.annotate(
            video_count=Count("videos", filter=Q(videos__deleted_at=None))
        ).order_by("name")
        return Response([{"name": t.name, "video_count": t.video_count} for t in tags])
