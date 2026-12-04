"""Playback endpoints.

Public (``/v1/``):
  POST /v1/videos/{id}/otp                 customer server, ``Authorization: Apisecret <key>``
  POST /v1/playback/session                the player, with the OTP from the embed code
  GET  /v1/playback/media/{token}/{path}   manifests (served) and segments (redirected)
  GET  /v1/playback/captions/{token}/{id}.vtt

Dashboard (``/api/app/``): player profiles, watermark templates, quick embeds, preview OTPs,
chapters and subtitles.
"""

from __future__ import annotations

from typing import Any, cast

from django.conf import settings
from django.core.cache import cache
from django.http import Http404, HttpRequest, HttpResponse, HttpResponseRedirect, JsonResponse
from django.shortcuts import get_object_or_404
from django.views.decorators.http import require_GET
from drf_spectacular.utils import OpenApiExample, extend_schema
from rest_framework import status
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import AllowAny, BasePermission, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from apps.accounts.models import Organization, User
from apps.analytics import ingest
from apps.core.audit import client_ip
from apps.core.permissions import HasActiveOrganization, requires
from apps.core.roles import Capability
from apps.developers.public import OTP_CREATOR, PublicApiView, public_schema
from apps.videos import captions, storage
from apps.videos.models import Chapter, Subtitle, Video

from . import delivery, otp, policies, services, sessions, theme
from .models import PlayerProfile, QuickEmbed, WatermarkTemplate
from .serializers import (
    ChaptersSerializer,
    CreatedQuickEmbedSerializer,
    CreateQuickEmbedSerializer,
    CreateSubtitleSerializer,
    GenerateSubtitleSerializer,
    OtpRequestSerializer,
    OtpResponseSerializer,
    PlayerDefaultsSerializer,
    PlayerProfileSerializer,
    PreviewRequestSerializer,
    PreviewResponseSerializer,
    QuickEmbedSerializer,
    SavePlayerProfileSerializer,
    SaveWatermarkTemplateSerializer,
    SessionRequestSerializer,
    SessionResponseSerializer,
    SubtitleDetailSerializer,
    SubtitleSerializer,
    UpdateSubtitleSerializer,
    WatermarkTemplateSerializer,
)

Perms = list[type[BasePermission]]
BASE: Perms = [IsAuthenticated, HasActiveOrganization]
VIEW: Perms = [*BASE, requires(Capability.VIEW_CONTENT)]
EDIT: Perms = [*BASE, requires(Capability.EDIT_CONTENT)]
PLAYER: Perms = [*BASE, requires(Capability.MANAGE_PLAYER)]
SECURITY: Perms = [*BASE, requires(Capability.MANAGE_SECURITY)]
MANIFEST_CACHE_SECONDS = 300
LIVE_MANIFEST_CACHE_SECONDS = 1


def _org(request: Request) -> Organization:
    return cast(Organization, request.organization)  # type: ignore[attr-defined]


def _user(request: Request) -> User:
    return cast(User, request.user)


def _video(public_id: str) -> Video:
    video = Video.objects.filter(public_id=public_id, deleted_at=None).first()
    if video is None:
        raise Http404
    return video


def _write_perms(view: APIView, read: Perms, write: Perms) -> list[BasePermission]:
    chosen = read if view.request.method in ("GET", "HEAD", "OPTIONS") else write
    return [p() for p in chosen]


# ============================================================================= public API


class OtpView(PublicApiView):
    """Mint a one-viewer OTP. Call it from your server for each page view; never from a browser."""

    levels = {"POST": OTP_CREATOR}
    rate_scope = "otp"

    @public_schema(
        tag="Playback",
        summary="Create an OTP",
        level=OTP_CREATOR,
        operation_id="create_otp",
        request=OtpRequestSerializer,
        responses={200: OtpResponseSerializer},
        errors=[400, 404, 409],
        description=(
            "Mint a one-time password for one viewer and one page view. Embed the player with "
            "`otp` and `playbackInfo`. With `policyId`, the policy fills in every field the "
            "request leaves out; fields you send win."
        ),
        examples=[
            OpenApiExample(
                "With a policy and a viewer watermark",
                value={
                    "policyId": "3",
                    "userId": "learner-123",
                    "email": "ada@example.com",
                    "annotate": '[{"type":"rtext","text":"{email}","alpha":"0.6",'
                    '"color":"0xFFFFFF","size":"15","interval":"5000"}]',
                },
                request_only=True,
            ),
            OpenApiExample(
                "OTP",
                value={"otp": "20160313versASE323...", "playbackInfo": "eyJ2aWRlb0lkIjoi..."},
                response_only=True,
            ),
        ],
    )
    def post(self, request: Request, video_id: str) -> Response:
        serializer = OtpRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        org = _org(request)
        video = Video.objects.filter(public_id=video_id).first()
        if video is None:
            return Response({"code": "video_not_found", "message": "No video with this id."}, 404)
        given, ttl = policies.apply(
            org, serializer.claim_input(), serializer.validated_data.get("ttl")
        )
        claims = services.build_claims(org, video, given)
        token = otp.issue(claims, ttl or settings.OTP_DEFAULT_TTL)
        return Response({"otp": token, "playbackInfo": otp.playback_info(video.public_id)})


class PlaybackSessionView(APIView):
    """The player trades an OTP for a playback session."""

    authentication_classes: list[Any] = []
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "playback"

    @extend_schema(
        operation_id="start_playback_session",
        request=SessionRequestSerializer,
        responses={200: SessionResponseSerializer},
        tags=["Playback"],
    )
    def post(self, request: Request) -> Response:
        serializer = SessionRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        d = serializer.validated_data
        country_header = settings.GEOIP_COUNTRY_HEADER
        country = ""
        if country_header:
            country = request.headers.get(country_header, "").strip().upper()[:2]
        viewer = sessions.Viewer(
            ip=client_ip(request),
            user_agent=request.headers.get("User-Agent", "")[:500],
            country=country if len(country) == 2 and country.isalpha() else None,
            ancestor_origins=d.get("ancestorOrigins") or [],
            referrer=d.get("referrer", ""),
            accept_language=request.headers.get("Accept-Language", "")[:200],
        )
        body = sessions.start(
            otp_token=d["otp"],
            playback_info=d["playbackInfo"],
            viewer=viewer,
            player=d.get("player"),
        )
        return Response(body, headers={"Cache-Control": "no-store"})


def _json_error(code: str, message: str, status_code: int) -> JsonResponse:
    return JsonResponse({"code": code, "message": message}, status=status_code)


@require_GET
def media(request: HttpRequest, token: str, path: str) -> HttpResponse:
    """Manifests from the session's video, with key URIs bound to the session; other files are a
    short redirect to object storage."""
    session = sessions.lookup(token)
    if session is None:
        return _json_error("session_invalid", "The playback session has expired.", 401)
    if not delivery.safe_path(path):
        return _json_error("not_found", "Not found.", 404)
    key = f"{session['prefix']}{path}"
    content_type = delivery.manifest_type(path)
    if content_type is None:
        return HttpResponseRedirect(delivery.redirect_url(key))

    # A live stream's playlists change with every segment: cache them for a second at most.
    live = bool(session.get("live"))
    cache_key = f"manifest:{key}"
    text = cache.get(cache_key)
    if text is None:
        data = storage.read_bytes(storage.media_bucket(), key)
        if data is None:
            return _json_error("not_found", "Not found.", 404)
        text = data.decode("utf-8")
        cache.set(
            cache_key, text, timeout=LIVE_MANIFEST_CACHE_SECONDS if live else MANIFEST_CACHE_SECONDS
        )
    ingest.manifest_fetched(session)
    if path.endswith(".m3u8"):
        text = delivery.rewrite_hls(text, token)
    cache_control = "no-cache" if live else "private, max-age=60"
    return HttpResponse(text, content_type=content_type, headers={"Cache-Control": cache_control})


@require_GET
def caption_file(request: HttpRequest, token: str, subtitle_id: int) -> HttpResponse:
    session = sessions.lookup(token)
    if session is None:
        return _json_error("session_invalid", "The playback session has expired.", 401)
    subtitle = Subtitle.unscoped.filter(
        pk=subtitle_id, video_id=session["video"], enabled=True, status=Subtitle.Status.READY
    ).first()
    if subtitle is None:
        return _json_error("not_found", "Not found.", 404)
    return HttpResponse(
        captions.to_vtt(subtitle.cues or []),
        content_type="text/vtt; charset=utf-8",
        headers={"Cache-Control": "private, max-age=300"},
    )


# ============================================================================= dashboard


class PreviewOtpView(APIView):
    """A ten-minute OTP for previews inside the dashboard. Site rules are not applied."""

    permission_classes = VIEW

    @extend_schema(request=PreviewRequestSerializer, responses=PreviewResponseSerializer)
    def post(self, request: Request, video_id: str) -> Response:
        serializer = PreviewRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        result = services.preview(_org(request), _video(video_id), serializer.claim_input())
        return Response(result)


class QuickEmbedsView(APIView):
    def get_permissions(self) -> list[BasePermission]:
        return _write_perms(self, VIEW, EDIT)

    @extend_schema(responses=QuickEmbedSerializer(many=True))
    def get(self, request: Request, video_id: str) -> Response:
        video = _video(video_id)
        embeds = QuickEmbed.objects.filter(video=video).select_related("created_by")
        return Response(QuickEmbedSerializer(embeds, many=True).data)

    @extend_schema(request=CreateQuickEmbedSerializer, responses={201: CreatedQuickEmbedSerializer})
    def post(self, request: Request, video_id: str) -> Response:
        serializer = CreateQuickEmbedSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        video = _video(video_id)
        embed, token = services.create_quick_embed(
            _org(request),
            video,
            label=serializer.validated_data.get("label", ""),
            days=serializer.validated_data["days"],
            given=serializer.claim_input(),
            user=_user(request),
            request=request,
        )
        info = otp.playback_info(video.public_id)
        return Response(
            {
                "embed": QuickEmbedSerializer(embed).data,
                "otp": token,
                "playback_info": info,
                "player_url": services.player_url(token, info),
            },
            status=status.HTTP_201_CREATED,
        )


class QuickEmbedView(APIView):
    permission_classes = EDIT

    @extend_schema(request=None, responses={204: None})
    def delete(self, request: Request, pk: int) -> Response:
        embed = get_object_or_404(QuickEmbed.objects.all(), pk=pk)
        services.revoke_quick_embed(embed, _user(request), request)
        return Response(status=status.HTTP_204_NO_CONTENT)


class PlayerProfilesView(APIView):
    def get_permissions(self) -> list[BasePermission]:
        return _write_perms(self, VIEW, PLAYER)

    @extend_schema(responses=PlayerProfileSerializer(many=True))
    def get(self, request: Request) -> Response:
        return Response(PlayerProfileSerializer(PlayerProfile.objects.all(), many=True).data)

    @extend_schema(request=SavePlayerProfileSerializer, responses={201: PlayerProfileSerializer})
    def post(self, request: Request) -> Response:
        serializer = SavePlayerProfileSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        d = serializer.validated_data
        profile = services.save_profile(
            _org(request),
            None,
            name=d.get("name", "Untitled player"),
            options=d.get("options", {}),
            is_default=d.get("is_default"),
        )
        return Response(PlayerProfileSerializer(profile).data, status=status.HTTP_201_CREATED)


class PlayerDefaultsView(APIView):
    """The built-in defaults every option falls back to."""

    permission_classes = VIEW

    @extend_schema(responses=PlayerDefaultsSerializer)
    def get(self, request: Request) -> Response:
        return Response({"theme": theme.DEFAULT_THEME})


class PlayerProfileView(APIView):
    def get_permissions(self) -> list[BasePermission]:
        return _write_perms(self, VIEW, PLAYER)

    @extend_schema(responses=PlayerProfileSerializer)
    def get(self, request: Request, pk: int) -> Response:
        return Response(
            PlayerProfileSerializer(get_object_or_404(PlayerProfile.objects, pk=pk)).data
        )

    @extend_schema(request=SavePlayerProfileSerializer, responses=PlayerProfileSerializer)
    def patch(self, request: Request, pk: int) -> Response:
        profile = get_object_or_404(PlayerProfile.objects, pk=pk)
        serializer = SavePlayerProfileSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        d = serializer.validated_data
        profile = services.save_profile(
            _org(request),
            profile,
            name=d.get("name"),
            options=d.get("options"),
            is_default=d.get("is_default"),
        )
        return Response(PlayerProfileSerializer(profile).data)

    @extend_schema(request=None, responses={204: None})
    def delete(self, request: Request, pk: int) -> Response:
        services.delete_profile(get_object_or_404(PlayerProfile.objects, pk=pk))
        return Response(status=status.HTTP_204_NO_CONTENT)


class WatermarkTemplatesView(APIView):
    def get_permissions(self) -> list[BasePermission]:
        return _write_perms(self, VIEW, SECURITY)

    @extend_schema(responses=WatermarkTemplateSerializer(many=True))
    def get(self, request: Request) -> Response:
        return Response(
            WatermarkTemplateSerializer(WatermarkTemplate.objects.all(), many=True).data
        )

    @extend_schema(
        request=SaveWatermarkTemplateSerializer, responses={201: WatermarkTemplateSerializer}
    )
    def post(self, request: Request) -> Response:
        serializer = SaveWatermarkTemplateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        d = serializer.validated_data
        template = services.save_template(
            _org(request),
            None,
            name=d.get("name", "Untitled watermark"),
            layers=d.get("layers", []),
        )
        return Response(WatermarkTemplateSerializer(template).data, status=status.HTTP_201_CREATED)


class WatermarkTemplateView(APIView):
    def get_permissions(self) -> list[BasePermission]:
        return _write_perms(self, VIEW, SECURITY)

    @extend_schema(request=SaveWatermarkTemplateSerializer, responses=WatermarkTemplateSerializer)
    def patch(self, request: Request, pk: int) -> Response:
        template = get_object_or_404(WatermarkTemplate.objects, pk=pk)
        serializer = SaveWatermarkTemplateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        d = serializer.validated_data
        template = services.save_template(
            _org(request), template, name=d.get("name"), layers=d.get("layers")
        )
        return Response(WatermarkTemplateSerializer(template).data)

    @extend_schema(request=None, responses={204: None})
    def delete(self, request: Request, pk: int) -> Response:
        get_object_or_404(WatermarkTemplate.objects, pk=pk).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class ChaptersView(APIView):
    def get_permissions(self) -> list[BasePermission]:
        return _write_perms(self, VIEW, EDIT)

    @extend_schema(responses=ChaptersSerializer)
    def get(self, request: Request, video_id: str) -> Response:
        chapters = Chapter.objects.filter(video=_video(video_id))
        return Response(ChaptersSerializer({"chapters": chapters}).data)

    @extend_schema(request=ChaptersSerializer, responses=ChaptersSerializer)
    def put(self, request: Request, video_id: str) -> Response:
        serializer = ChaptersSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        chapters = services.replace_chapters(
            _video(video_id), serializer.validated_data["chapters"]
        )
        return Response(ChaptersSerializer({"chapters": chapters}).data)


class SubtitlesView(APIView):
    parser_classes = [JSONParser, MultiPartParser, FormParser]

    def get_permissions(self) -> list[BasePermission]:
        return _write_perms(self, VIEW, EDIT)

    @extend_schema(responses=SubtitleSerializer(many=True))
    def get(self, request: Request, video_id: str) -> Response:
        subtitles = Subtitle.objects.filter(video=_video(video_id))
        return Response(SubtitleSerializer(subtitles, many=True).data)

    @extend_schema(request=CreateSubtitleSerializer, responses={201: SubtitleDetailSerializer})
    def post(self, request: Request, video_id: str) -> Response:
        serializer = CreateSubtitleSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        d = serializer.validated_data
        video = _video(video_id)
        upload = d.get("file")
        if upload is not None:
            if upload.size > captions.MAX_FILE_BYTES:
                return Response(
                    {"code": "file_too_large", "message": "Caption files can be up to 2 MB."},
                    status=400,
                )
            subtitle = services.create_subtitle(
                video,
                language=d["language"],
                label=d.get("label", ""),
                source=Subtitle.Source.UPLOAD,
                data=upload.read(),
                filename=upload.name or "",
            )
        else:
            subtitle = services.create_subtitle(
                video,
                language=d["language"],
                label=d.get("label", ""),
                source=Subtitle.Source.MANUAL,
                cues=d["cues"],
            )
        return Response(SubtitleDetailSerializer(subtitle).data, status=status.HTTP_201_CREATED)


class SubtitleView(APIView):
    def get_permissions(self) -> list[BasePermission]:
        return _write_perms(self, VIEW, EDIT)

    def _get(self, video_id: str, pk: int) -> Subtitle:
        return get_object_or_404(
            Subtitle.objects.select_related("video"), pk=pk, video=_video(video_id)
        )

    @extend_schema(responses=SubtitleDetailSerializer)
    def get(self, request: Request, video_id: str, pk: int) -> Response:
        return Response(SubtitleDetailSerializer(self._get(video_id, pk)).data)

    @extend_schema(request=UpdateSubtitleSerializer, responses=SubtitleDetailSerializer)
    def patch(self, request: Request, video_id: str, pk: int) -> Response:
        serializer = UpdateSubtitleSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        subtitle = services.update_subtitle(self._get(video_id, pk), serializer.validated_data)
        return Response(SubtitleDetailSerializer(subtitle).data)

    @extend_schema(request=None, responses={204: None})
    def delete(self, request: Request, video_id: str, pk: int) -> Response:
        self._get(video_id, pk).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class GenerateSubtitleView(APIView):
    permission_classes = EDIT

    @extend_schema(request=GenerateSubtitleSerializer, responses={202: SubtitleSerializer})
    def post(self, request: Request, video_id: str) -> Response:
        serializer = GenerateSubtitleSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        subtitle = services.generate_subtitle(
            _video(video_id),
            serializer.validated_data["language"],
            serializer.validated_data.get("label", ""),
        )
        return Response(SubtitleSerializer(subtitle).data, status=status.HTTP_202_ACCEPTED)
