"""Playback endpoints.

``POST /v1/videos/{id}/otp``            a customer's server mints an OTP with its API key
``POST /v1/playback/session``           the player trades the OTP for a session
``GET  /v1/playback/media/{token}/...`` manifests, and redirects to segments and images
``GET  /v1/playback/captions/{token}``  one caption track as WebVTT
``POST /api/app/videos/{id}/preview/``  a short OTP for the dashboard's own preview
``/api/app/videos/{id}/embeds/``        long-lived embed links: list, create, revoke
``/api/app/security/sites/``           the organization's registered websites
``/api/app/videos/{id}/chapters/``      chapters: list, replace
``/api/app/videos/{id}/subtitles/``     caption tracks: list, add, edit, delete
"""

from __future__ import annotations

from typing import Any, cast

from django.conf import settings
from django.http import HttpRequest, HttpResponse, HttpResponseRedirect, JsonResponse
from django.utils import timezone
from django.views.decorators.http import require_safe
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema
from rest_framework import status
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import (
    SAFE_METHODS,
    AllowAny,
    BasePermission,
    IsAuthenticated,
)
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle
from rest_framework.views import APIView

from apps.accounts.models import Organization, User
from apps.core.audit import client_ip
from apps.core.exceptions import ServiceError
from apps.core.permissions import HasActiveOrganization, requires
from apps.core.roles import Capability
from apps.developers.authentication import (
    ApiKeyAuthentication,
    ApiKeyRateThrottle,
    requires_level,
)
from apps.developers.models import ApiKeyLevel
from apps.videos import captions, storage
from apps.videos.models import Chapter, Subtitle, Video

from . import delivery, otp, services, sessions
from .models import QuickEmbed
from .serializers import (
    ChaptersSerializer,
    CreatedQuickEmbedSerializer,
    CreateQuickEmbedSerializer,
    CreateSubtitleSerializer,
    OtpRequestSerializer,
    OtpSerializer,
    PreviewSerializer,
    QuickEmbedSerializer,
    RegisteredSitesSerializer,
    SessionRequestSerializer,
    SubtitleDetailSerializer,
    SubtitleSerializer,
    UpdateSubtitleSerializer,
)

NO_STORE = {"Cache-Control": "private, no-store"}


def _video(org: Organization, video_id: str) -> Video:
    video = Video.unscoped.filter(organization=org, public_id=video_id, deleted_at=None).first()
    if video is None:
        raise ServiceError("video_not_found", "No video with this id.", 404)
    return video


# ----------------------------------------------------------------------------- customer server


class OtpThrottle(ApiKeyRateThrottle):
    scope = "otp"


class OtpView(APIView):
    authentication_classes = [ApiKeyAuthentication]
    permission_classes = [requires_level(ApiKeyLevel.OTP_CREATOR)]
    throttle_classes = [OtpThrottle]

    @extend_schema(
        tags=["playback"],
        summary="Create an OTP for one viewer",
        request=OtpRequestSerializer,
        responses=OtpSerializer,
    )
    def post(self, request: Request, video_id: str) -> Response:
        serializer = OtpRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        org = cast(Organization, request.organization)  # type: ignore[attr-defined]
        video = _video(org, video_id)
        claims = services.build_claims(
            org,
            video,
            services.ClaimInput(
                watermark=data.get("annotate"),
                watermark_template_id=data.get("watermarkTemplateId"),
                domains=data.get("whitelisthref"),
                ip_geo=data.get("ipGeo"),
                user_id=data.get("userId", ""),
                name=data.get("name", ""),
                email=data.get("email", ""),
                player=data.get("player"),
                policy_id=data.get("policyId"),
                offline=data.get("offline"),
            ),
        )
        token = otp.issue(claims, data.get("ttl", settings.OTP_DEFAULT_TTL))
        return Response(
            {"otp": token, "playbackInfo": otp.playback_info(video.public_id)}, headers=NO_STORE
        )


# ----------------------------------------------------------------------------- player


class PlaybackThrottle(AnonRateThrottle):
    scope = "playback"


class SessionView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [PlaybackThrottle]

    @extend_schema(
        tags=["playback"],
        summary="Start a playback session (called by the player)",
        request=SessionRequestSerializer,
        responses=OpenApiTypes.OBJECT,
    )
    def post(self, request: Request) -> Response:
        serializer = SessionRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        header = settings.GEOIP_COUNTRY_HEADER
        country = request.headers.get(header, "").strip().upper() if header else ""
        viewer = sessions.Viewer(
            ip=client_ip(request),
            user_agent=request.headers.get("User-Agent", ""),
            country=country or None,
            ancestor_origins=data.get("ancestorOrigins", []),
            referrer=data.get("referrer", ""),
        )
        body = sessions.start(
            otp_token=data["otp"],
            playback_info=data["playbackInfo"],
            viewer=viewer,
            player=data.get("player"),
        )
        return Response(body, status=status.HTTP_201_CREATED, headers=NO_STORE)


def _error(code: str, message: str, status_code: int) -> JsonResponse:
    return JsonResponse({"code": code, "message": message}, status=status_code, headers=NO_STORE)


def _live_session(token: str) -> dict[str, Any] | JsonResponse:
    session = sessions.lookup(token)
    if session is None:
        return _error("session_invalid", "The playback session has expired.", 401)
    if not sessions.video_alive(session["video"], session["version"]):
        return _error("video_unavailable", "This video is no longer available.", 404)
    if not sessions.plan_in_force(session["org"]):
        return _error("plan_inactive", "This video can't be played right now.", 403)
    return session


@require_safe
def media(request: HttpRequest, token: str, path: str) -> HttpResponse:
    """Manifests are answered here; everything else redirects to a short-lived signed URL."""
    session = _live_session(token)
    if isinstance(session, JsonResponse):
        return session
    if not delivery.safe_path(path):
        return _error("not_found", "Not found.", 404)
    content_type = delivery.manifest_type(path)
    if content_type is None:
        return HttpResponseRedirect(
            delivery.redirect_url(session["prefix"], path), headers=NO_STORE
        )
    data = storage.read_bytes(storage.media_bucket(), f"{session['prefix']}{path}")
    if data is None:
        return _error("not_found", "Not found.", 404)
    if path.endswith(".m3u8"):
        data = delivery.rewrite_hls(data.decode(), token).encode()
    return HttpResponse(data, content_type=content_type, headers=NO_STORE)


@require_safe
def captions_vtt(request: HttpRequest, token: str, pk: int) -> HttpResponse:
    session = _live_session(token)
    if isinstance(session, JsonResponse):
        return session
    track = Subtitle.unscoped.filter(
        pk=pk, video_id=session["video"], enabled=True, status=Subtitle.Status.READY
    ).first()
    if track is None:
        return _error("not_found", "Not found.", 404)
    return HttpResponse(
        captions.to_vtt(track.cues), content_type="text/vtt; charset=utf-8", headers=NO_STORE
    )


# ----------------------------------------------------------------------------- dashboard


class PreviewView(APIView):
    permission_classes = [
        IsAuthenticated,
        HasActiveOrganization,
        requires(Capability.VIEW_CONTENT),
    ]

    @extend_schema(
        tags=["playback"],
        summary="Preview a video in the player",
        description="A 10-minute link for the signed-in person. Site and country rules are skipped.",
        request=None,
        responses=PreviewSerializer,
    )
    def post(self, request: Request, video_id: str) -> Response:
        org = cast(Organization, request.organization)  # type: ignore[attr-defined]
        link = services.preview(org, _video(org, video_id), services.ClaimInput())
        return Response(link, headers=NO_STORE)


VIEW: list[type[BasePermission]] = [
    IsAuthenticated,
    HasActiveOrganization,
    requires(Capability.VIEW_CONTENT),
]
EDIT: list[type[BasePermission]] = [
    IsAuthenticated,
    HasActiveOrganization,
    requires(Capability.EDIT_CONTENT),
]
SECURE: list[type[BasePermission]] = [
    IsAuthenticated,
    HasActiveOrganization,
    requires(Capability.MANAGE_SECURITY),
]


class RegisteredSitesView(APIView):
    """Everyone who works with videos sees the list, since it decides where they play."""

    def get_permissions(self) -> list[BasePermission]:
        return [p() for p in (VIEW if self.request.method in SAFE_METHODS else SECURE)]

    @extend_schema(
        tags=["security"], summary="List registered websites", responses=RegisteredSitesSerializer
    )
    def get(self, request: Request) -> Response:
        org = cast(Organization, request.organization)  # type: ignore[attr-defined]
        return Response({"domains": services.registered_sites(org.pk)})

    @extend_schema(
        tags=["security"],
        summary="Replace the registered websites",
        description="Applies to every video at once, including links that are already in use.",
        request=RegisteredSitesSerializer,
        responses=RegisteredSitesSerializer,
    )
    def put(self, request: Request) -> Response:
        serializer = RegisteredSitesSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        org = cast(Organization, request.organization)  # type: ignore[attr-defined]
        domains = services.save_registered_sites(
            org, serializer.validated_data["domains"], cast(User, request.user), request
        )
        return Response({"domains": domains})


class QuickEmbedsView(APIView):
    permission_classes = EDIT

    @extend_schema(
        tags=["playback"],
        summary="List a video's active embed links",
        responses=QuickEmbedSerializer(many=True),
    )
    def get(self, request: Request, video_id: str) -> Response:
        org = cast(Organization, request.organization)  # type: ignore[attr-defined]
        embeds = QuickEmbed.objects.filter(
            video=_video(org, video_id), revoked_at=None, expires_at__gt=timezone.now()
        ).select_related("created_by")
        return Response(QuickEmbedSerializer(embeds, many=True).data)

    @extend_schema(
        tags=["playback"],
        summary="Create an embed link",
        request=CreateQuickEmbedSerializer,
        responses={201: CreatedQuickEmbedSerializer},
    )
    def post(self, request: Request, video_id: str) -> Response:
        serializer = CreateQuickEmbedSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        org = cast(Organization, request.organization)  # type: ignore[attr-defined]
        video = _video(org, video_id)
        text = data["watermark"].strip()
        embed, token = services.create_quick_embed(
            org,
            video,
            label=data["label"],
            days=data["days"],
            given=services.ClaimInput(
                domains=data["domains"],
                watermark=[{"type": "moving", "text": text}] if text else None,
            ),
            user=cast(User, request.user),
            request=request,
        )
        url = services.player_url(token, otp.playback_info(video.public_id))
        return Response(
            CreatedQuickEmbedSerializer({"embed": embed, "player_url": url}).data,
            status=status.HTTP_201_CREATED,
            headers=NO_STORE,
        )


class QuickEmbedView(APIView):
    permission_classes = EDIT

    @extend_schema(tags=["playback"], summary="Revoke an embed link", responses={204: None})
    def delete(self, request: Request, video_id: str, pk: int) -> Response:
        org = cast(Organization, request.organization)  # type: ignore[attr-defined]
        embed = QuickEmbed.objects.filter(video=_video(org, video_id), pk=pk).first()
        if embed is None:
            raise ServiceError("embed_not_found", "No embed link with this id.", 404)
        services.revoke_quick_embed(embed, cast(User, request.user), request)
        return Response(status=status.HTTP_204_NO_CONTENT)


class ReadContentWriteEdit(APIView):
    """Anyone who can see the library may read; changing needs edit rights."""

    def get_permissions(self) -> list[BasePermission]:
        return [p() for p in (VIEW if self.request.method in SAFE_METHODS else EDIT)]

    def video(self, video_id: str) -> Video:
        org = cast(Organization, self.request.organization)  # type: ignore[attr-defined]
        return _video(org, video_id)


class ChaptersView(ReadContentWriteEdit):
    @extend_schema(
        tags=["playback"], summary="List a video's chapters", responses=ChaptersSerializer
    )
    def get(self, request: Request, video_id: str) -> Response:
        chapters = Chapter.objects.filter(video=self.video(video_id)).order_by("start")
        return Response(ChaptersSerializer({"chapters": chapters}).data)

    @extend_schema(
        tags=["playback"],
        summary="Replace a video's chapters",
        request=ChaptersSerializer,
        responses=ChaptersSerializer,
    )
    def put(self, request: Request, video_id: str) -> Response:
        serializer = ChaptersSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        chapters = services.replace_chapters(
            self.video(video_id), serializer.validated_data["chapters"]
        )
        return Response(ChaptersSerializer({"chapters": chapters}).data)


class SubtitlesView(ReadContentWriteEdit):
    parser_classes = [JSONParser, MultiPartParser, FormParser]

    @extend_schema(
        tags=["playback"],
        summary="List a video's caption tracks",
        responses=SubtitleSerializer(many=True),
    )
    def get(self, request: Request, video_id: str) -> Response:
        tracks = Subtitle.objects.filter(video=self.video(video_id))
        return Response(SubtitleSerializer(tracks, many=True).data)

    @extend_schema(
        tags=["playback"],
        summary="Add captions from a file or by hand",
        request=CreateSubtitleSerializer,
        responses={201: SubtitleDetailSerializer},
    )
    def post(self, request: Request, video_id: str) -> Response:
        serializer = CreateSubtitleSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        video = self.video(video_id)
        common = {"language": data["language"], "label": data.get("label", "")}
        upload = data.get("file")
        if upload is not None:
            if upload.size > captions.MAX_FILE_BYTES:
                raise ServiceError("file_too_large", "Caption files can be up to 2 MB.")
            track = services.create_subtitle(
                video,
                **common,
                source=Subtitle.Source.UPLOAD,
                data=upload.read(),
                filename=upload.name or "",
            )
        else:
            track = services.create_subtitle(
                video, **common, source=Subtitle.Source.MANUAL, cues=data["cues"]
            )
        return Response(SubtitleDetailSerializer(track).data, status=status.HTTP_201_CREATED)


class SubtitleView(ReadContentWriteEdit):
    def track(self, video_id: str, pk: int) -> Subtitle:
        track = (
            Subtitle.objects.select_related("video")
            .filter(video=self.video(video_id), pk=pk)
            .first()
        )
        if track is None:
            raise ServiceError("captions_not_found", "No captions with this id.", 404)
        return track

    @extend_schema(
        tags=["playback"], summary="One caption track", responses=SubtitleDetailSerializer
    )
    def get(self, request: Request, video_id: str, pk: int) -> Response:
        return Response(SubtitleDetailSerializer(self.track(video_id, pk)).data)

    @extend_schema(
        tags=["playback"],
        summary="Edit a caption track",
        request=UpdateSubtitleSerializer,
        responses=SubtitleDetailSerializer,
    )
    def patch(self, request: Request, video_id: str, pk: int) -> Response:
        serializer = UpdateSubtitleSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        track = services.update_subtitle(self.track(video_id, pk), serializer.validated_data)
        return Response(SubtitleDetailSerializer(track).data)

    @extend_schema(tags=["playback"], summary="Delete a caption track", responses={204: None})
    def delete(self, request: Request, video_id: str, pk: int) -> Response:
        self.track(video_id, pk).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
