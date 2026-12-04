"""Public REST API v1: live streams (``/v1/live``).

Every view extends ``PublicApiView`` (API-key auth, key levels, rate limit, Idempotency-Key,
metering). The rules live in ``apps.live.services``; these views only translate field names.
"""

from __future__ import annotations

from typing import Any, cast

from drf_spectacular.utils import OpenApiExample, OpenApiParameter
from rest_framework import status
from rest_framework.request import Request
from rest_framework.response import Response

from apps.accounts.models import Organization
from apps.developers.public import EDITOR, OTP_CREATOR, VIEWER, PublicApiView, public_schema
from apps.playback.serializers import OtpRequestSerializer, OtpResponseSerializer

from . import playback, services
from .serializers import (
    ApiCreatedLiveStreamSerializer,
    ApiLiveStreamSerializer,
    ApiSaveLiveStreamSerializer,
)

TAG = "Live"
STREAM_ID = OpenApiParameter("stream_id", str, OpenApiParameter.PATH, description="Stream id")


def _org(request: Request) -> Organization:
    return cast(Organization, request.organization)  # type: ignore[attr-defined]


def _stream_body(stream: Any, key: str | None = None) -> dict[str, Any]:
    body = dict(ApiLiveStreamSerializer(stream).data)
    if key:
        body["ingest"] = services.ingest_for(stream, key).as_dict()
        body["streamKey"] = key
    return body


class ApiLiveStreamsView(PublicApiView):
    levels = {"POST": EDITOR}
    idempotent_methods = frozenset({"POST"})

    @public_schema(
        tag=TAG,
        summary="Create a live stream",
        level=EDITOR,
        operation_id="create_live_stream",
        request=ApiSaveLiveStreamSerializer,
        responses={201: ApiCreatedLiveStreamSerializer},
        errors=[400, 402, 409],
        idempotent=True,
        description=(
            "Create a stream and its ingest settings. `streamKey` is in this answer only: store "
            "it, or rotate it from the dashboard. Point OBS (or any RTMP or SRT encoder) at "
            "`ingest.rtmp.server` with `ingest.rtmp.streamKey`, or at `ingest.srt.url`. Needs a "
            "live plan or the trial (`402 live_unavailable` otherwise)."
        ),
        examples=[
            OpenApiExample(
                "Weekly class",
                value={
                    "title": "Weekly class",
                    "dvr": True,
                    "record": True,
                    "chatMode": "authenticated",
                },
                request_only=True,
            )
        ],
    )
    def post(self, request: Request) -> Response:
        serializer = ApiSaveLiveStreamSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        stream, key = services.create_stream(
            _org(request), None, serializer.service_data(), request
        )
        return Response(_stream_body(stream, key), status=status.HTTP_201_CREATED)


class ApiLiveStreamView(PublicApiView):
    levels = {"GET": VIEWER, "DELETE": EDITOR}

    @public_schema(
        tag=TAG,
        summary="Get a live stream",
        level=VIEWER,
        operation_id="get_live_stream",
        parameters=[STREAM_ID],
        responses=ApiLiveStreamSerializer,
        errors=[404],
        description=(
            "Status (`idle`, `live`, `ended` or `scheduled`), settings, ingest (key masked), "
            "the current or latest broadcast and the recordings of the last 10."
        ),
    )
    def get(self, request: Request, stream_id: str) -> Response:
        return Response(_stream_body(services.get_stream(stream_id)))

    @public_schema(
        tag=TAG,
        summary="Delete a live stream",
        level=EDITOR,
        operation_id="delete_live_stream",
        parameters=[STREAM_ID],
        responses={204: None},
        errors=[404, 409],
        description=(
            "Delete a stream that is not live (`409 stream_live` otherwise; stop it first). "
            "Recordings already in your video library are kept."
        ),
    )
    def delete(self, request: Request, stream_id: str) -> Response:
        services.delete_stream(services.get_stream(stream_id), None, request)
        return Response(status=status.HTTP_204_NO_CONTENT)


class ApiStartLiveView(PublicApiView):
    levels = {"POST": EDITOR}

    @public_schema(
        tag=TAG,
        summary="Start a live stream",
        level=EDITOR,
        operation_id="start_live_stream",
        parameters=[STREAM_ID],
        responses=ApiLiveStreamSerializer,
        errors=[402, 404],
        description=(
            "Make a scheduled or ended stream `idle`, so the encoder can connect. The stream "
            "goes `live` when video arrives. Calling it on a live stream changes nothing."
        ),
    )
    def post(self, request: Request, stream_id: str) -> Response:
        return Response(_stream_body(services.start_stream(services.get_stream(stream_id))))


class ApiStopLiveView(PublicApiView):
    levels = {"POST": EDITOR}

    @public_schema(
        tag=TAG,
        summary="Stop a live stream",
        level=EDITOR,
        operation_id="stop_live_stream",
        parameters=[STREAM_ID],
        responses=ApiLiveStreamSerializer,
        errors=[404],
        description=(
            "Disconnect the encoder and end the broadcast (`ended`). With recording on, the "
            "recording is made next and `live:recording_ready` fires when it can play. Start "
            "the stream again before the encoder reconnects."
        ),
    )
    def post(self, request: Request, stream_id: str) -> Response:
        stream = services.stop_stream(services.get_stream(stream_id), None, request)
        return Response(_stream_body(stream))


class ApiLiveOtpView(PublicApiView):
    """Mint a viewer OTP for a live stream, exactly like a video OTP."""

    levels = {"POST": OTP_CREATOR}
    rate_scope = "otp"

    @public_schema(
        tag=TAG,
        summary="Create a live OTP",
        level=OTP_CREATOR,
        operation_id="create_live_otp",
        parameters=[STREAM_ID],
        request=OtpRequestSerializer,
        responses={200: OtpResponseSerializer},
        errors=[400, 402, 404],
        description=(
            "Mint a one-time password for one viewer of a live stream. It takes the same fields "
            "as a video OTP (`policyId`, `annotate`, `whitelisthref`, `ipGeo`, `userId`, ...); "
            "the stream's own watermark and site rules fill in what you leave out. The OTP can "
            "be minted before the stream starts, but playback only begins once it is `live`. `userId` "
            "becomes the viewer's chat identity in `authenticated` chat."
        ),
    )
    def post(self, request: Request, stream_id: str) -> Response:
        serializer = OtpRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        stream = services.get_stream(stream_id)
        body = playback.mint_otp(
            _org(request), stream, serializer.claim_input(), serializer.validated_data.get("ttl")
        )
        return Response(body)
