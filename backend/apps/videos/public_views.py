"""Public REST API v1: videos, uploads, chapters, files, params, tags and folders.

Every view extends ``PublicApiView`` (API-key auth, key levels, rate limit, Idempotency-Key,
metering). Business rules live in ``apps.videos.services`` and ``apps.playback.services``; these
views only translate the public field names.
"""

from __future__ import annotations

import math
from typing import Any, cast

from django.db.models import Count, Q, QuerySet
from django.urls import reverse
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiExample, OpenApiParameter
from rest_framework import status
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.request import Request
from rest_framework.response import Response

from apps.accounts.models import Organization
from apps.core.exceptions import ServiceError
from apps.developers.public import EDITOR, UPLOADER, VIEWER, PublicApiView, public_schema
from apps.playback import services as playback_services

from . import captions, services, signals, storage
from .models import Chapter, FileKind, Folder, MediaFile, Subtitle, Tag, Video, VideoStatus
from .public_serializers import (
    ApiAddFileSerializer,
    ApiChaptersSerializer,
    ApiCompleteUploadSerializer,
    ApiCreatedUploadSerializer,
    ApiCreateUploadSerializer,
    ApiDeleteResultSerializer,
    ApiFileDetailSerializer,
    ApiFileSerializer,
    ApiFolderSerializer,
    ApiImportUrlSerializer,
    ApiParamsSerializer,
    ApiReplaceVideoSerializer,
    ApiSaveFolderSerializer,
    ApiTagResultSerializer,
    ApiTagSerializer,
    ApiTagVideosSerializer,
    ApiUpdateFolderSerializer,
    ApiUpdateVideoSerializer,
    ApiVideoPageSerializer,
    ApiVideoSerializer,
    file_row,
    validate_params,
)
from .views import library

DEFAULT_LIMIT = 20
MAX_LIMIT = 100
MAX_PUBLIC_PARTS = 1000
MAX_DELETE_IDS = 100
VIDEO_ID = OpenApiParameter("video_id", str, OpenApiParameter.PATH, description="Video id")


def _org(request: Request) -> Organization:
    return cast(Organization, request.organization)  # type: ignore[attr-defined]


def _fail(exc: services.VideoError) -> ServiceError:
    return ServiceError(exc.code, exc.message, exc.status)


def _video(public_id: str) -> Video:
    video = library().filter(public_id=public_id, deleted_at=None).first()
    if video is None:
        raise ServiceError("video_not_found", "No video with this id.", 404)
    return video


def _folder(folder_id: Any) -> Folder | None:
    if folder_id is None:
        return None
    folder = Folder.objects.filter(pk=folder_id).first()
    if folder is None:
        raise ServiceError("folder_not_found", "No folder with this id.", 404)
    return folder


def _video_body(public_id: str) -> dict[str, Any]:
    return dict(ApiVideoSerializer(_video(public_id)).data)


def _int(value: str | None, default: int, low: int, high: int) -> int:
    try:
        return max(low, min(high, int(value or default)))
    except ValueError:
        return default


# ----------------------------------------------------------------------------- videos


VIDEO_EXAMPLE = {
    "id": "6f1c2a9e4b7d4e0f9a3c5b8d2e1f0a7c",
    "title": "Lesson 1: Getting started",
    "description": "",
    "status": "ready",
    "progress": 100,
    "upload_time": 1767225600,
    "length": 612.4,
    "tags": ["course", "module-1"],
    "totalSizeMb": 512.37,
    "originalSizeMb": 201.9,
    "posters": [{"url": "https://media.example.com/...poster_1280.jpg", "width": 1280, "height": 720}],
    "folderId": 4,
    "folderPath": [{"id": 3, "name": "Courses"}, {"id": 4, "name": "Module 1"}],
    "error": None,
}  # fmt: skip


class VideosView(PublicApiView):
    levels = {"GET": VIEWER, "PUT": UPLOADER, "DELETE": EDITOR}
    idempotent_methods = frozenset({"PUT"})

    @public_schema(
        tag="Videos",
        summary="List videos",
        level=VIEWER,
        operation_id="list_videos",
        responses=ApiVideoPageSerializer,
        description="Newest first. Videos in the trash are not listed.",
        parameters=[
            OpenApiParameter("q", str, description="Title contains this, or an exact video id"),
            OpenApiParameter("folderId", str, description="A folder id, or `root`"),
            OpenApiParameter("tag", str, description="Has this tag (case-insensitive)"),
            OpenApiParameter(
                "status",
                str,
                description="Comma-separated: uploading, queued, processing, ready, failed",
            ),
            OpenApiParameter("page", int, description="From 1"),
            OpenApiParameter(
                "limit", int, description=f"1 to {MAX_LIMIT}, default {DEFAULT_LIMIT}"
            ),
        ],
        examples=[
            OpenApiExample(
                "A page", value={"count": 1, "page": 1, "limit": 20, "rows": [VIDEO_EXAMPLE]}
            )
        ],
    )
    def get(self, request: Request) -> Response:
        params = request.query_params
        qs: QuerySet[Video] = library().filter(deleted_at=None)
        if q := params.get("q", "").strip():
            qs = qs.filter(Q(title__icontains=q) | Q(public_id=q.lower()))
        folder = params.get("folderId", "")
        if folder == "root":
            qs = qs.filter(folder=None)
        elif folder:
            qs = qs.filter(folder_id=int(folder) if folder.isdigit() else -1)
        if tag := params.get("tag", "").strip():
            qs = qs.filter(tags__name__iexact=tag)
        if statuses := [s.strip() for s in params.get("status", "").split(",") if s.strip()]:
            qs = qs.filter(status__in=statuses)
        qs = qs.order_by("-created_at", "-pk").distinct()
        limit = _int(params.get("limit"), DEFAULT_LIMIT, 1, MAX_LIMIT)
        page = _int(params.get("page"), 1, 1, 1_000_000)
        rows = list(qs[(page - 1) * limit : page * limit])
        return Response(
            {
                "count": qs.count(),
                "page": page,
                "limit": limit,
                "rows": ApiVideoSerializer(rows, many=True).data,
            }
        )

    @public_schema(
        tag="Videos",
        summary="Create a video and its upload policy",
        level=UPLOADER,
        operation_id="create_upload",
        request=ApiCreateUploadSerializer,
        responses={201: ApiCreatedUploadSerializer},
        errors=[400, 402, 404],
        idempotent=True,
        description=(
            "Creates the video (status `uploading`) and an S3 multipart upload. Split the file "
            "into `partSize` pieces, `PUT` each to its URL in order, keep each response's `ETag` "
            "header, then call `POST /v1/videos/{id}/uploaded`. Part URLs last `expiresIn` "
            "seconds. Plan limits answer 402 (`plan_inactive`, `video_limit`, `storage_limit`)."
        ),
        examples=[
            OpenApiExample(
                "Request",
                value={
                    "title": "Lesson 1",
                    "folderId": 4,
                    "filename": "lesson-1.mp4",
                    "size": 52428800,
                },
                request_only=True,
            )
        ],
    )
    def put(self, request: Request) -> Response:
        serializer = ApiCreateUploadSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        d = serializer.validated_data
        try:
            video, part_size = services.create_upload(
                _org(request),
                None,
                filename=d["filename"],
                size=d["size"],
                content_type=d.get("contentType", ""),
                title=d.get("title", ""),
                folder=_folder(d.get("folderId")),
            )
        except services.VideoError as exc:
            raise _fail(exc) from exc
        mib = 1024 * 1024
        floor = math.ceil(d["size"] / MAX_PUBLIC_PARTS / mib) * mib
        part_size = max(part_size, floor)
        count = max(1, math.ceil(d["size"] / part_size))
        parts = [
            {"partNumber": n, "url": storage.presign_part(video.source_key, video.upload_id, n)}
            for n in range(1, count + 1)
        ]
        body = {
            "video": _video_body(video.public_id),
            "upload": {
                "uploadId": video.upload_id,
                "partSize": part_size,
                "partCount": count,
                "expiresIn": storage.PRESIGN_UPLOAD_SECONDS,
                "parts": parts,
                "completeUrl": request.build_absolute_uri(
                    reverse("v1:video-uploaded", args=[video.public_id])
                ),
            },
        }
        return Response(body, status=status.HTTP_201_CREATED)

    @public_schema(
        tag="Videos",
        summary="Move videos to the trash",
        level=EDITOR,
        operation_id="delete_videos",
        responses=ApiDeleteResultSerializer,
        errors=[400, 404],
        parameters=[
            OpenApiParameter(
                "ids",
                str,
                required=True,
                description=f"Comma-separated video ids, up to {MAX_DELETE_IDS}",
            )
        ],
        description=(
            "Trashed videos stop playing at once and are deleted for good after 7 days; restore "
            "them from the dashboard. If any id is unknown nothing is deleted (404)."
        ),
    )
    def delete(self, request: Request) -> Response:
        ids = [
            i.strip().lower() for i in request.query_params.get("ids", "").split(",") if i.strip()
        ]
        if not ids or len(ids) > MAX_DELETE_IDS:
            raise ServiceError("invalid_ids", f"Give 1 to {MAX_DELETE_IDS} video ids in ?ids=.")
        videos = list(Video.objects.filter(public_id__in=ids, deleted_at=None))
        missing = sorted(set(ids) - {v.public_id for v in videos})
        if missing:
            raise ServiceError("video_not_found", f"No video with id {missing[0]}.", 404)
        count = services.trash(videos, None, request)
        return Response({"count": count})


class ImportUrlView(PublicApiView):
    levels = {"PUT": UPLOADER}
    idempotent_methods = frozenset({"PUT"})

    @public_schema(
        tag="Videos",
        summary="Import a video from a URL",
        level=UPLOADER,
        operation_id="import_video_url",
        request=ApiImportUrlSerializer,
        responses={201: ApiVideoSerializer},
        errors=[400, 402, 404],
        idempotent=True,
        description=(
            "A worker downloads the file (public http/https addresses only, up to 5 redirects), "
            "then processes it like an upload. Watch for the `video:ready` webhook."
        ),
    )
    def put(self, request: Request) -> Response:
        serializer = ApiImportUrlSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        d = serializer.validated_data
        try:
            video = services.import_url(
                _org(request),
                None,
                url=d["url"],
                title=d.get("title", ""),
                folder=_folder(d.get("folderId")),
            )
        except services.VideoError as exc:
            raise _fail(exc) from exc
        return Response(_video_body(video.public_id), status=status.HTTP_201_CREATED)


class UploadedView(PublicApiView):
    levels = {"POST": UPLOADER}

    @public_schema(
        tag="Videos",
        summary="Complete an upload",
        level=UPLOADER,
        operation_id="complete_upload",
        request=ApiCompleteUploadSerializer,
        responses=ApiVideoSerializer,
        errors=[400, 402, 404, 409],
        parameters=[VIDEO_ID],
        description=(
            "Call when every part is uploaded. Send the parts' ETags, or no body to use the "
            "parts already stored. Processing starts; the video becomes `queued`."
        ),
    )
    def post(self, request: Request, video_id: str) -> Response:
        serializer = ApiCompleteUploadSerializer(data=request.data or {})
        serializer.is_valid(raise_exception=True)
        video = _video(video_id)
        if video.status != VideoStatus.UPLOADING or not video.upload_id:
            raise ServiceError("not_uploading", "This upload has already finished.", 409)
        given = serializer.validated_data.get("parts")
        try:
            if given:
                parts = [{"PartNumber": p["partNumber"], "ETag": p["etag"]} for p in given]
            else:
                parts = [
                    {"PartNumber": p["PartNumber"], "ETag": p["ETag"]}
                    for p in services.upload_parts(video)
                ]
                if not parts:
                    raise services.VideoError(
                        "upload_incomplete", "No parts have been uploaded yet."
                    )
            services.complete_upload(video, parts)
        except services.VideoError as exc:
            raise _fail(exc) from exc
        return Response(_video_body(video_id))


class VideoView(PublicApiView):
    levels = {"GET": VIEWER, "POST": EDITOR, "PUT": EDITOR}

    @public_schema(
        tag="Videos",
        summary="Get a video",
        level=VIEWER,
        operation_id="get_video",
        responses=ApiVideoSerializer,
        errors=[404],
        parameters=[VIDEO_ID],
        examples=[OpenApiExample("Video", value=VIDEO_EXAMPLE)],
    )
    def get(self, request: Request, video_id: str) -> Response:
        return Response(_video_body(video_id))

    def _save(self, request: Request, video_id: str, replace: bool) -> Response:
        cls = ApiReplaceVideoSerializer if replace else ApiUpdateVideoSerializer
        serializer = cls(data=request.data)
        serializer.is_valid(raise_exception=True)
        d = serializer.validated_data
        video = _video(video_id)
        changes: dict[str, Any] = {}
        if replace:
            changes = {
                "title": d["title"],
                "description": d.get("description", ""),
                "folder": _folder(d.get("folderId")),
                "tags": d.get("tags", []),
            }
        else:
            for field in ("title", "description", "tags"):
                if field in d:
                    changes[field] = d[field]
            if "folderId" in d:
                changes["folder"] = _folder(d["folderId"])
        try:
            services.update_video(video, changes)
        except services.VideoError as exc:
            raise _fail(exc) from exc
        return Response(_video_body(video_id))

    @public_schema(
        tag="Videos",
        summary="Update a video",
        level=EDITOR,
        operation_id="update_video",
        request=ApiUpdateVideoSerializer,
        responses=ApiVideoSerializer,
        errors=[400, 404],
        parameters=[VIDEO_ID],
        description="Changes only the fields you send. `tags` replaces the video's tags.",
    )
    def post(self, request: Request, video_id: str) -> Response:
        return self._save(request, video_id, replace=False)

    @public_schema(
        tag="Videos",
        summary="Replace a video's details",
        level=EDITOR,
        operation_id="replace_video",
        request=ApiReplaceVideoSerializer,
        responses=ApiVideoSerializer,
        errors=[400, 404],
        parameters=[VIDEO_ID],
        description=(
            "Sets every editable field: `title` is required, and fields left out are reset "
            "(empty description, root folder, no tags)."
        ),
    )
    def put(self, request: Request, video_id: str) -> Response:
        return self._save(request, video_id, replace=True)


class ChaptersView(PublicApiView):
    levels = {"GET": VIEWER, "PUT": EDITOR}

    @public_schema(
        tag="Videos",
        summary="Get chapters",
        level=VIEWER,
        operation_id="get_chapters",
        responses=ApiChaptersSerializer,
        errors=[404],
        parameters=[VIDEO_ID],
    )
    def get(self, request: Request, video_id: str) -> Response:
        chapters = Chapter.objects.filter(video=_video(video_id)).order_by("start")
        return Response(ApiChaptersSerializer({"chapters": chapters}).data)

    @public_schema(
        tag="Videos",
        summary="Replace chapters",
        level=EDITOR,
        operation_id="replace_chapters",
        request=ApiChaptersSerializer,
        responses=ApiChaptersSerializer,
        errors=[400, 404],
        parameters=[VIDEO_ID],
        description="Up to 200 chapters, each starting inside the video. An empty list clears them.",
        examples=[
            OpenApiExample(
                "Chapters",
                value={
                    "chapters": [{"start": 0, "title": "Intro"}, {"start": 95.5, "title": "Setup"}]
                },
            )
        ],
    )
    def put(self, request: Request, video_id: str) -> Response:
        serializer = ApiChaptersSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        video = _video(video_id)
        chapters = playback_services.replace_chapters(video, serializer.validated_data["chapters"])
        signals.video_updated.send(sender=Video, video=video)
        return Response(ApiChaptersSerializer({"chapters": chapters}).data)


# ----------------------------------------------------------------------------- files


def _file(video: Video, file_id: str) -> MediaFile | Subtitle:
    kind, _, raw = file_id.partition("_")
    item: MediaFile | Subtitle | None = None
    if raw.isdigit() and kind == "poster":
        item = MediaFile.objects.filter(video=video, kind=FileKind.POSTER, pk=int(raw)).first()
    elif raw.isdigit() and kind == "subtitle":
        item = Subtitle.objects.filter(video=video, pk=int(raw)).first()
    if item is None:
        raise ServiceError("file_not_found", "No file with this id on this video.", 404)
    return item


def _files(video: Video) -> list[dict[str, Any]]:
    posters = MediaFile.objects.filter(video=video, kind=FileKind.POSTER).order_by(
        "-created_at", "-width"
    )
    subtitles = Subtitle.objects.filter(video=video).order_by("language")
    items: list[MediaFile | Subtitle] = [*posters, *subtitles]
    return [file_row(f, video) for f in items]


class FilesView(PublicApiView):
    levels = {"GET": VIEWER, "POST": EDITOR}
    idempotent_methods = frozenset({"POST"})
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    @public_schema(
        tag="Files",
        summary="List posters and caption tracks",
        level=VIEWER,
        operation_id="list_video_files",
        responses=ApiFileSerializer(many=True),
        errors=[404],
        parameters=[VIDEO_ID],
    )
    def get(self, request: Request, video_id: str) -> Response:
        return Response(ApiFileSerializer(_files(_video(video_id)), many=True).data)

    @public_schema(
        tag="Files",
        summary="Add a poster or caption track",
        level=EDITOR,
        operation_id="add_video_file",
        request={
            "multipart/form-data": ApiAddFileSerializer,
            "application/json": ApiAddFileSerializer,
        },
        responses={201: ApiFileSerializer, 202: ApiVideoSerializer},
        errors=[400, 404, 409],
        parameters=[VIDEO_ID],
        idempotent=True,
        description=(
            "Multipart with `kind=poster` and a JPG or PNG `file` (up to 5 MB) sets the poster. "
            "`kind=subtitle` with an SRT or WebVTT `file` (up to 2 MB), `language` and optional "
            '`label` adds a caption track. JSON `{"kind": "poster", "time": 12.5}` picks the '
            "poster from a frame; that runs in the background (202) and ends with a "
            "`poster:uploaded` webhook."
        ),
    )
    def post(self, request: Request, video_id: str) -> Response:
        serializer = ApiAddFileSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        d = serializer.validated_data
        video = _video(video_id)
        upload = d.get("file")
        try:
            if d["kind"] == "poster" and upload is None:
                services.poster_from_frame(video, d["time"])
                return Response(_video_body(video_id), status=status.HTTP_202_ACCEPTED)
            if d["kind"] == "poster":
                media = services.upload_poster(video, upload)
                video = _video(video_id)
                return Response(file_row(media, video), status=status.HTTP_201_CREATED)
        except services.VideoError as exc:
            raise _fail(exc) from exc
        if upload.size > captions.MAX_FILE_BYTES:
            raise ServiceError("file_too_large", "Caption files can be up to 2 MB.")
        subtitle = playback_services.create_subtitle(
            video,
            language=d["language"],
            label=d.get("label", ""),
            source=Subtitle.Source.UPLOAD,
            data=upload.read(),
            filename=upload.name or "",
        )
        return Response(file_row(subtitle, video), status=status.HTTP_201_CREATED)


FILE_ID = OpenApiParameter(
    "file_id", str, OpenApiParameter.PATH, description="`poster_<n>` or `subtitle_<n>`"
)


class FileView(PublicApiView):
    levels = {"GET": VIEWER, "DELETE": EDITOR}

    @public_schema(
        tag="Files",
        summary="Get a poster or caption track",
        level=VIEWER,
        operation_id="get_video_file",
        responses=ApiFileDetailSerializer,
        errors=[404],
        parameters=[VIDEO_ID, FILE_ID],
        description="Caption tracks include their cues.",
    )
    def get(self, request: Request, video_id: str, file_id: str) -> Response:
        video = _video(video_id)
        return Response(file_row(_file(video, file_id), video, detail=True))

    @public_schema(
        tag="Files",
        summary="Delete a poster or caption track",
        level=EDITOR,
        operation_id="delete_video_file",
        responses={204: None},
        errors=[404, 409],
        parameters=[VIDEO_ID, FILE_ID],
        description="The poster in use can't be deleted (409 `poster_in_use`); set another first.",
    )
    def delete(self, request: Request, video_id: str, file_id: str) -> Response:
        video = _video(video_id)
        item = _file(video, file_id)
        if isinstance(item, Subtitle):
            item.delete()
        else:
            try:
                services.delete_poster_file(video, item)
            except services.VideoError as exc:
                raise _fail(exc) from exc
        return Response(status=status.HTTP_204_NO_CONTENT)


# ----------------------------------------------------------------------------- params


class ParamsView(PublicApiView):
    levels = {"GET": VIEWER, "POST": EDITOR}

    @public_schema(
        tag="Videos",
        summary="Get custom params",
        level=VIEWER,
        operation_id="get_video_params",
        responses=ApiParamsSerializer,
        errors=[404],
        parameters=[VIDEO_ID],
    )
    def get(self, request: Request, video_id: str) -> Response:
        return Response({"params": _video(video_id).params or {}})

    @public_schema(
        tag="Videos",
        summary="Set custom params",
        level=EDITOR,
        operation_id="set_video_params",
        request=ApiParamsSerializer,
        responses=ApiParamsSerializer,
        errors=[400, 404],
        parameters=[VIDEO_ID],
        description=(
            "Your own key/value metadata, such as a course or product id. Merges into the "
            "existing params: a string sets a key, null removes it. Up to 50 keys of 1 to 64 "
            "characters (letters, digits, `_ . : -`); values up to 1024 characters."
        ),
        examples=[
            OpenApiExample(
                "Set one, remove one", value={"params": {"courseId": "c-101", "legacyId": None}}
            )
        ],
    )
    def post(self, request: Request, video_id: str) -> Response:
        video = _video(video_id)
        merged = validate_params(request.data.get("params"), dict(video.params or {}))
        services.set_params(video, merged)
        return Response({"params": merged})


# ----------------------------------------------------------------------------- tags


class TagsView(PublicApiView):
    levels = {"GET": VIEWER, "POST": EDITOR, "PUT": EDITOR}

    @public_schema(
        tag="Videos",
        summary="List tags",
        level=VIEWER,
        operation_id="list_tags",
        responses=ApiTagSerializer(many=True),
    )
    def get(self, request: Request) -> Response:
        tags = Tag.objects.annotate(
            count=Count("videos", filter=Q(videos__deleted_at=None))
        ).order_by("name")
        return Response([{"name": t.name, "videoCount": t.count} for t in tags])

    def _apply(self, request: Request, replace: bool) -> Response:
        serializer = ApiTagVideosSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        ids = {i.lower() for i in serializer.validated_data["videos"]}
        videos = list(library().filter(public_id__in=ids, deleted_at=None))
        missing = sorted(ids - {v.public_id for v in videos})
        if missing:
            raise ServiceError("video_not_found", f"No video with id {missing[0]}.", 404)
        tags = serializer.validated_data["tags"]
        if not replace and not tags:
            raise ServiceError("invalid_tags", "Give at least one tag to add.")
        try:
            count = services.set_tags(videos, tags, replace=replace)
        except services.VideoError as exc:
            raise _fail(exc) from exc
        return Response({"count": count})

    @public_schema(
        tag="Videos",
        summary="Add tags to videos",
        level=EDITOR,
        operation_id="add_tags",
        request=ApiTagVideosSerializer,
        responses=ApiTagResultSerializer,
        errors=[400, 404],
        description="Adds the tags to each video, keeping its other tags (up to 20 per video).",
        examples=[
            OpenApiExample(
                "Tag two videos",
                value={
                    "videos": ["6f1c2a9e4b7d4e0f9a3c5b8d2e1f0a7c", "0a9b..."],
                    "tags": ["course"],
                },
                request_only=True,
            )
        ],
    )
    def post(self, request: Request) -> Response:
        return self._apply(request, replace=False)

    @public_schema(
        tag="Videos",
        summary="Replace videos' tags",
        level=EDITOR,
        operation_id="replace_tags",
        request=ApiTagVideosSerializer,
        responses=ApiTagResultSerializer,
        errors=[400, 404],
        description="Makes `tags` the only tags of each video. An empty list removes all tags.",
    )
    def put(self, request: Request) -> Response:
        return self._apply(request, replace=True)


# ----------------------------------------------------------------------------- folders


def _folders() -> QuerySet[Folder]:
    return Folder.objects.annotate(
        video_count=Count("videos", filter=Q(videos__deleted_at=None))
    ).order_by("name")


def _get_folder(pk: int) -> Folder:
    folder = _folders().filter(pk=pk).first()
    if folder is None:
        raise ServiceError("folder_not_found", "No folder with this id.", 404)
    return folder


FOLDER_ID = OpenApiParameter("folder_id", int, OpenApiParameter.PATH, description="Folder id")


class FoldersView(PublicApiView):
    levels = {"GET": VIEWER, "POST": EDITOR}
    idempotent_methods = frozenset({"POST"})

    @public_schema(
        tag="Folders",
        summary="List folders",
        level=VIEWER,
        operation_id="list_folders",
        responses=ApiFolderSerializer(many=True),
        parameters=[
            OpenApiParameter(
                "parentId", OpenApiTypes.STR, description="Only children of this folder, or `root`"
            )
        ],
        description="Every folder, or one level with `parentId`. Folders nest up to 8 deep.",
    )
    def get(self, request: Request) -> Response:
        qs = _folders()
        parent = request.query_params.get("parentId", "")
        if parent == "root":
            qs = qs.filter(parent=None)
        elif parent:
            qs = qs.filter(parent_id=int(parent) if parent.isdigit() else -1)
        return Response(ApiFolderSerializer(qs, many=True).data)

    @public_schema(
        tag="Folders",
        summary="Create a folder",
        level=EDITOR,
        operation_id="create_folder",
        request=ApiSaveFolderSerializer,
        responses={201: ApiFolderSerializer},
        errors=[400, 404, 409],
        idempotent=True,
    )
    def post(self, request: Request) -> Response:
        serializer = ApiSaveFolderSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        d = serializer.validated_data
        try:
            folder = services.create_folder(_org(request), d["name"], _folder(d.get("parentId")))
        except services.VideoError as exc:
            raise _fail(exc) from exc
        return Response(
            ApiFolderSerializer(_get_folder(folder.pk)).data, status=status.HTTP_201_CREATED
        )


class FolderView(PublicApiView):
    levels = {"GET": VIEWER, "PUT": EDITOR, "DELETE": EDITOR}

    @public_schema(
        tag="Folders",
        summary="Get a folder",
        level=VIEWER,
        operation_id="get_folder",
        responses=ApiFolderSerializer,
        errors=[404],
        parameters=[FOLDER_ID],
    )
    def get(self, request: Request, folder_id: int) -> Response:
        return Response(ApiFolderSerializer(_get_folder(folder_id)).data)

    @public_schema(
        tag="Folders",
        summary="Rename or move a folder",
        level=EDITOR,
        operation_id="update_folder",
        request=ApiUpdateFolderSerializer,
        responses=ApiFolderSerializer,
        errors=[400, 404, 409],
        parameters=[FOLDER_ID],
        description="Send `name`, `parentId` (null moves it to the root), or both.",
    )
    def put(self, request: Request, folder_id: int) -> Response:
        folder = _get_folder(folder_id)
        serializer = ApiUpdateFolderSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        d = serializer.validated_data
        changes: dict[str, Any] = {}
        if "name" in d:
            changes["name"] = d["name"]
        if "parentId" in d:
            changes["parent"] = _folder(d["parentId"])
        try:
            services.update_folder(folder, changes)
        except services.VideoError as exc:
            raise _fail(exc) from exc
        return Response(ApiFolderSerializer(_get_folder(folder_id)).data)

    @public_schema(
        tag="Folders",
        summary="Delete a folder",
        level=EDITOR,
        operation_id="delete_folder",
        responses={204: None},
        errors=[404, 409],
        parameters=[FOLDER_ID],
        description="Only empty folders (no subfolders, no videos outside the trash).",
    )
    def delete(self, request: Request, folder_id: int) -> Response:
        try:
            services.delete_folder(_get_folder(folder_id))
        except services.VideoError as exc:
            raise _fail(exc) from exc
        return Response(status=status.HTTP_204_NO_CONTENT)
