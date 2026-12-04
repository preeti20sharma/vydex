"""Public REST API v1: analytics (``/v1/analytics/...``), viewer level."""

from __future__ import annotations

from typing import cast

from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiExample, OpenApiParameter
from rest_framework.request import Request
from rest_framework.response import Response

from apps.accounts.models import Organization
from apps.developers.public import VIEWER, PublicApiView, public_schema
from apps.videos.models import Video

from . import gating, queries
from .serializers import ApiUserAnalyticsSerializer, ApiVideoAnalyticsSerializer

RANGE = [
    OpenApiParameter(
        "start", OpenApiTypes.DATE, description="First day, UTC (default: 29 days before `end`)"
    ),
    OpenApiParameter("end", OpenApiTypes.DATE, description="Last day, UTC, included (default: today)"),
]  # fmt: skip
RANGE_NOTE = (
    "Days are UTC. The range is at most 400 days, and starts no earlier than your plan's "
    "analytics history allows. A **view** is a playback the viewer started; watch time is time "
    "actually played. Bandwidth is estimated from the bitrate played."
)


def _org(request: Request) -> Organization:
    return cast(Organization, request.organization)  # type: ignore[attr-defined]


class VideoAnalyticsView(PublicApiView):
    levels = {"GET": VIEWER}

    @public_schema(
        tag="Analytics",
        summary="Video analytics",
        level=VIEWER,
        operation_id="get_video_analytics",
        parameters=RANGE,
        responses=ApiVideoAnalyticsSerializer,
        errors=[400, 404],
        description=(
            "Views, viewers, watch time, completion rate, estimated bandwidth, a daily series "
            "and a 5-second engagement heatmap for one video. " + RANGE_NOTE
        ),
        examples=[
            OpenApiExample(
                "Video analytics",
                value={
                    "videoId": "5f1c0a9e2b7d4c3a8e6f1b2d",
                    "title": "Why videos leak",
                    "start": "2026-11-05",
                    "end": "2026-12-04",
                    "views": 412,
                    "viewers": 188,
                    "watchSeconds": 190440,
                    "avgWatchSeconds": 462.2,
                    "completionRate": 0.41,
                    "bandwidthBytes": 52800000000,
                    "daily": [{"date": "2026-12-04", "views": 17, "watchSeconds": 7710}],
                    "heatmap": [{"start": 0, "views": 412}, {"start": 5, "views": 405}],
                },
                response_only=True,
            )
        ],
    )
    def get(self, request: Request, video_id: str) -> Response:
        org = _org(request)
        video = Video.objects.filter(public_id=video_id).first()
        if video is None:
            return Response({"code": "video_not_found", "message": "No video with this id."}, 404)
        q = queries.parse(org, {k: request.query_params.get(k) for k in ("start", "end")})
        return Response(queries.public_video(org, video, q))


class UserAnalyticsView(PublicApiView):
    levels = {"GET": VIEWER}

    @public_schema(
        tag="Analytics",
        summary="Viewer analytics",
        level=VIEWER,
        operation_id="get_user_analytics",
        parameters=RANGE,
        responses=ApiUserAnalyticsSerializer,
        errors=[400, 402, 404],
        description=(
            "Watch time per video for one viewer: the `userId` you passed when minting their "
            "OTPs. Answers 404 when that userId has no playback in the range. Needs a plan with "
            "per-viewer watch time (402 `plan_feature_unavailable` otherwise). " + RANGE_NOTE
        ),
        examples=[
            OpenApiExample(
                "Viewer analytics",
                value={
                    "userId": "learner-123",
                    "start": "2026-11-05",
                    "end": "2026-12-04",
                    "views": 14,
                    "watchSeconds": 8630,
                    "lastSeen": "2026-12-03T18:22:41Z",
                    "blocked": False,
                    "videos": [
                        {
                            "videoId": "5f1c0a9e2b7d4c3a8e6f1b2d",
                            "title": "Why videos leak",
                            "views": 3,
                            "watchSeconds": 2140,
                            "lastSeen": "2026-12-03T18:22:41Z",
                        }
                    ],
                },
                response_only=True,
            )
        ],
    )
    def get(self, request: Request, user_id: str) -> Response:
        org = _org(request)
        if not gating.has(org, gating.PER_USER):
            return Response(
                {
                    "code": "plan_feature_unavailable",
                    "message": "Per-viewer analytics are not included in your plan.",
                },
                402,
            )
        q = queries.parse(org, {k: request.query_params.get(k) for k in ("start", "end")})
        body = queries.public_user(org, user_id[:128], q)
        if body is None:
            return Response(
                {"code": "user_not_found", "message": "No playback by this userId in the range."},
                404,
            )
        return Response(body)
