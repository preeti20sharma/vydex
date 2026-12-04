"""Dashboard API for live streams, under ``/api/app/live/``.

Reading needs *View content*; everything else needs *Manage live* (Owner, Admin, Uploader).
"""

from __future__ import annotations

from typing import Any, cast

from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import status
from rest_framework.permissions import BasePermission, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import Organization, User
from apps.core.exceptions import ServiceError
from apps.core.permissions import HasActiveOrganization, requires
from apps.core.roles import Capability
from apps.playback.serializers import PreviewResponseSerializer

from . import chat, gating, playback, services
from .models import ChatMessage, LiveSession, LiveStream, Poll
from .serializers import (
    ChatMessageSerializer,
    ChatPageSerializer,
    CountSerializer,
    CreatedStreamSerializer,
    CreateMuteSerializer,
    LiveAccessSerializer,
    LiveSessionSerializer,
    LiveStreamSerializer,
    MuteSerializer,
    PollSerializer,
    RotatedKeySerializer,
    SavePollSerializer,
    SaveStreamSerializer,
    SendMessageSerializer,
    SlowModeSerializer,
    StreamHealthSerializer,
    ingest_dict,
)

Perms = list[type[BasePermission]]
BASE: Perms = [IsAuthenticated, HasActiveOrganization]
VIEW: Perms = [*BASE, requires(Capability.VIEW_CONTENT)]
MANAGE: Perms = [*BASE, requires(Capability.MANAGE_LIVE)]


def _org(request: Request) -> Organization:
    return cast(Organization, request.organization)  # type: ignore[attr-defined]


def _user(request: Request) -> User:
    return cast(User, request.user)


def _perms(view: APIView) -> list[BasePermission]:
    chosen = VIEW if view.request.method in ("GET", "HEAD", "OPTIONS") else MANAGE
    return [p() for p in chosen]


def _chat_fail(exc: chat.ChatError) -> ServiceError:
    status_code = 429 if exc.code in {"slow_mode", "rate_limited"} else 400
    return ServiceError(exc.code, exc.message, status_code)


def _poll(stream: LiveStream, poll_id: int) -> Poll:
    poll = (
        Poll.unscoped.select_related("stream__organization")
        .filter(stream=stream, pk=poll_id)
        .first()
    )
    if poll is None:
        raise ServiceError("poll_not_found", "No poll with this id.", 404)
    return poll


TAB = OpenApiParameter(
    "tab", str, enum=["active", "scheduled", "past"], description="Active: live and idle streams"
)


class AccessView(APIView):
    permission_classes = VIEW

    @extend_schema(responses=LiveAccessSerializer, operation_id="live_access")
    def get(self, request: Request) -> Response:
        return Response(LiveAccessSerializer(gating.access(_org(request)).as_dict()).data)


class StreamsView(APIView):
    def get_permissions(self) -> list[BasePermission]:
        return _perms(self)

    @extend_schema(parameters=[TAB], responses=LiveStreamSerializer(many=True))
    def get(self, request: Request) -> Response:
        tab = request.query_params.get("tab", "active")
        rows = LiveStream.objects.filter(**services.tab_filter(tab)).select_related("organization")
        if tab == "scheduled":
            rows = rows.order_by("scheduled_at", "-created_at")
        elif tab == "past":
            rows = rows.order_by("-ended_at", "-created_at")[:100]
        else:
            rows = rows.order_by("-status", "-started_at", "-created_at")
        return Response(LiveStreamSerializer(rows, many=True).data)

    @extend_schema(request=SaveStreamSerializer, responses={201: CreatedStreamSerializer})
    def post(self, request: Request) -> Response:
        serializer = SaveStreamSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        stream, key = services.create_stream(
            _org(request), _user(request), serializer.service_data(), request
        )
        body = {
            "stream": LiveStreamSerializer(stream).data,
            "stream_key": key,
            "ingest": ingest_dict(services.ingest_for(stream, key)),
        }
        return Response(body, status=status.HTTP_201_CREATED)


class StreamView(APIView):
    def get_permissions(self) -> list[BasePermission]:
        return _perms(self)

    @extend_schema(responses=LiveStreamSerializer)
    def get(self, request: Request, stream_id: str) -> Response:
        return Response(LiveStreamSerializer(services.get_stream(stream_id)).data)

    @extend_schema(request=SaveStreamSerializer, responses=LiveStreamSerializer)
    def patch(self, request: Request, stream_id: str) -> Response:
        stream = services.get_stream(stream_id)
        serializer = SaveStreamSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        services.update_stream(stream, serializer.service_data())
        return Response(LiveStreamSerializer(stream).data)

    @extend_schema(request=None, responses={204: None})
    def delete(self, request: Request, stream_id: str) -> Response:
        services.delete_stream(services.get_stream(stream_id), _user(request), request)
        return Response(status=status.HTTP_204_NO_CONTENT)


class RotateKeyView(APIView):
    permission_classes = MANAGE

    @extend_schema(request=None, responses=RotatedKeySerializer)
    def post(self, request: Request, stream_id: str) -> Response:
        stream = services.get_stream(stream_id)
        key = services.rotate_key(stream, _user(request), request)
        return Response(
            {"stream_key": key, "ingest": ingest_dict(services.ingest_for(stream, key))}
        )


class StartView(APIView):
    permission_classes = MANAGE

    @extend_schema(request=None, responses=LiveStreamSerializer, operation_id="live_stream_start")
    def post(self, request: Request, stream_id: str) -> Response:
        stream = services.start_stream(services.get_stream(stream_id))
        return Response(LiveStreamSerializer(stream).data)


class StopView(APIView):
    permission_classes = MANAGE

    @extend_schema(request=None, responses=LiveStreamSerializer, operation_id="live_stream_stop")
    def post(self, request: Request, stream_id: str) -> Response:
        stream = services.stop_stream(services.get_stream(stream_id), _user(request), request)
        return Response(LiveStreamSerializer(stream).data)


class PreviewView(APIView):
    permission_classes = VIEW

    @extend_schema(
        request=None, responses=PreviewResponseSerializer, operation_id="live_preview_otp"
    )
    def post(self, request: Request, stream_id: str) -> Response:
        return Response(playback.preview(_org(request), services.get_stream(stream_id)))


class HealthView(APIView):
    permission_classes = VIEW

    @extend_schema(responses=StreamHealthSerializer)
    def get(self, request: Request, stream_id: str) -> Response:
        stream = services.get_stream(stream_id)
        session = services.active_session(stream)
        body = {
            "status": stream.status,
            "viewers": services.viewers(stream),
            "peak_viewers": session.peak_viewers if session else 0,
            "session": LiveSessionSerializer(session).data if session else None,
            "samples": (session.health or []) if session else [],
        }
        return Response(body)


class SessionsView(APIView):
    permission_classes = VIEW

    @extend_schema(responses=LiveSessionSerializer(many=True))
    def get(self, request: Request, stream_id: str) -> Response:
        stream = services.get_stream(stream_id)
        rows = LiveSession.unscoped.select_related("video").filter(stream=stream)[:50]
        return Response(LiveSessionSerializer(rows, many=True).data)


# ----------------------------------------------------------------------------- moderation


class ChatView(APIView):
    def get_permissions(self) -> list[BasePermission]:
        return _perms(self)

    @extend_schema(
        parameters=[
            OpenApiParameter("before", int, description="Messages older than this id"),
            OpenApiParameter("include_deleted", bool),
        ],
        responses=ChatPageSerializer,
    )
    def get(self, request: Request, stream_id: str) -> Response:
        stream = services.get_stream(stream_id)
        rows = ChatMessage.unscoped.filter(stream=stream)
        if request.query_params.get("include_deleted") not in ("1", "true"):
            rows = rows.filter(deleted_at=None)
        before = request.query_params.get("before", "")
        if before.isdigit():
            rows = rows.filter(pk__lt=int(before))
        page = list(rows.order_by("-pk")[:101])
        body = {
            "results": ChatMessageSerializer(list(reversed(page[:100])), many=True).data,
            "has_more": len(page) > 100,
        }
        return Response(body)

    @extend_schema(request=SendMessageSerializer, responses={201: ChatMessageSerializer})
    def post(self, request: Request, stream_id: str) -> Response:
        stream = services.get_stream(stream_id)
        gating.require(_org(request))
        serializer = SendMessageSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            message = chat.post(
                stream, chat.moderator(_user(request)), serializer.validated_data["text"]
            )
        except chat.ChatError as exc:
            raise _chat_fail(exc) from exc
        return Response(ChatMessageSerializer(message).data, status=status.HTTP_201_CREATED)


class ChatMessageView(APIView):
    permission_classes = MANAGE

    @extend_schema(request=None, responses={204: None})
    def delete(self, request: Request, stream_id: str, message_id: int) -> Response:
        stream = services.get_stream(stream_id)
        if not chat.delete_message(stream, message_id, _user(request)):
            raise ServiceError("message_not_found", "No message with this id.", 404)
        return Response(status=status.HTTP_204_NO_CONTENT)


class ClearChatView(APIView):
    permission_classes = MANAGE

    @extend_schema(request=None, responses=CountSerializer)
    def post(self, request: Request, stream_id: str) -> Response:
        return Response({"count": chat.clear(services.get_stream(stream_id), _user(request))})


class SlowModeView(APIView):
    permission_classes = MANAGE

    @extend_schema(request=SlowModeSerializer, responses=SlowModeSerializer)
    def put(self, request: Request, stream_id: str) -> Response:
        serializer = SlowModeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        stream = chat.set_slow_mode(
            services.get_stream(stream_id), serializer.validated_data["seconds"]
        )
        return Response({"seconds": stream.slow_mode_seconds})


class MutesView(APIView):
    def get_permissions(self) -> list[BasePermission]:
        return _perms(self)

    @extend_schema(responses=MuteSerializer(many=True))
    def get(self, request: Request, stream_id: str) -> Response:
        return Response(MuteSerializer(chat.mutes(services.get_stream(stream_id)), many=True).data)

    @extend_schema(request=CreateMuteSerializer, responses={201: MuteSerializer})
    def post(self, request: Request, stream_id: str) -> Response:
        serializer = CreateMuteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        d = serializer.validated_data
        try:
            row = chat.mute(
                services.get_stream(stream_id), d["author_id"], d.get("minutes"), _user(request)
            )
        except chat.ChatError as exc:
            raise _chat_fail(exc) from exc
        return Response(MuteSerializer(row).data, status=status.HTTP_201_CREATED)


class MuteView(APIView):
    permission_classes = MANAGE

    @extend_schema(request=None, responses={204: None})
    def delete(self, request: Request, stream_id: str, author_id: str) -> Response:
        if not chat.unmute(services.get_stream(stream_id), author_id):
            raise ServiceError("mute_not_found", "This viewer is not muted.", 404)
        return Response(status=status.HTTP_204_NO_CONTENT)


# ----------------------------------------------------------------------------- polls


class PollsView(APIView):
    def get_permissions(self) -> list[BasePermission]:
        return _perms(self)

    @extend_schema(responses=PollSerializer(many=True))
    def get(self, request: Request, stream_id: str) -> Response:
        stream = services.get_stream(stream_id)
        return Response(PollSerializer(Poll.unscoped.filter(stream=stream), many=True).data)

    @extend_schema(request=SavePollSerializer, responses={201: PollSerializer})
    def post(self, request: Request, stream_id: str) -> Response:
        serializer = SavePollSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            poll = chat.create_poll(
                services.get_stream(stream_id), _user(request), dict(serializer.validated_data)
            )
        except chat.ChatError as exc:
            raise _chat_fail(exc) from exc
        return Response(PollSerializer(poll).data, status=status.HTTP_201_CREATED)


class PollView(APIView):
    def get_permissions(self) -> list[BasePermission]:
        return _perms(self)

    @extend_schema(responses=PollSerializer)
    def get(self, request: Request, stream_id: str, poll_id: int) -> Response:
        return Response(PollSerializer(_poll(services.get_stream(stream_id), poll_id)).data)

    @extend_schema(request=SavePollSerializer, responses=PollSerializer)
    def patch(self, request: Request, stream_id: str, poll_id: int) -> Response:
        poll = _poll(services.get_stream(stream_id), poll_id)
        serializer = SavePollSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        try:
            chat.update_poll(poll, dict(serializer.validated_data))
        except chat.ChatError as exc:
            raise _chat_fail(exc) from exc
        return Response(PollSerializer(poll).data)

    @extend_schema(request=None, responses={204: None})
    def delete(self, request: Request, stream_id: str, poll_id: int) -> Response:
        chat.delete_poll(_poll(services.get_stream(stream_id), poll_id))
        return Response(status=status.HTTP_204_NO_CONTENT)


def _poll_action(name: str, action: Any) -> type[APIView]:
    class _View(APIView):
        permission_classes = MANAGE

        @extend_schema(request=None, responses=PollSerializer, operation_id=f"live_poll_{name}")
        def post(self, request: Request, stream_id: str, poll_id: int) -> Response:
            poll = _poll(services.get_stream(stream_id), poll_id)
            try:
                action(poll)
            except chat.ChatError as exc:
                raise _chat_fail(exc) from exc
            return Response(PollSerializer(poll).data)

    _View.__name__ = f"Poll{name.title()}View"
    return _View


PollOpenView = _poll_action("open", chat.open_poll)
PollCloseView = _poll_action("close", chat.close_poll)
PollRevealView = _poll_action("reveal", chat.reveal_poll)
