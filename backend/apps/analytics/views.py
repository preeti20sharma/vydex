"""Analytics, piracy tracker and security endpoints.

Player (``/v1/``):
  POST /v1/playback/heartbeat                     session token, every 10 s

Dashboard (``/api/app/``):
  GET  analytics/{overview,bandwidth,videos,views,watch-time,devices,blocked}/   view analytics
  GET  analytics/videos/{video_id}/                                             view analytics
  GET  piracy/{summary,viewers,timeline,export}/                                view analytics
  GET|POST piracy/blocks/, DELETE piracy/blocks/{id}/, POST piracy/warn/        manage security*
  GET|POST piracy/watch-rules/, GET|PATCH|DELETE piracy/watch-rules/{id}/       manage security*
  GET|PUT piracy/settings/                                                      manage security*
  GET|PUT security/settings/, POST security/original-download/,
  GET|POST|DELETE security/fairplay/                                            manage security
  (* reading needs view analytics)
"""

from __future__ import annotations

import csv
import io
from typing import Any, cast

from django.conf import settings
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import status
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import AllowAny, BasePermission, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import Organization, User
from apps.core.exceptions import ServiceError
from apps.core.permissions import HasActiveOrganization, requires
from apps.core.roles import Capability
from apps.developers import ratelimit
from apps.videos.models import Folder, Video

from . import gating, ingest, integrity, piracy, queries, samples, security
from .models import BlockedEntity, PiracyFinding, SecuritySettings, WatchTimeRule
from .serializers import (
    BandwidthSerializer,
    BlockedEntitySerializer,
    BlockedSerializer,
    CreateBlockSerializer,
    DevicesSerializer,
    FairPlayStatusSerializer,
    FairPlayUploadSerializer,
    HeartbeatResponseSerializer,
    HeartbeatSerializer,
    IntegrityResponseSerializer,
    IntegritySerializer,
    OverviewSerializer,
    PiracySettingsSerializer,
    PiracySummarySerializer,
    PiracyViewersSerializer,
    SaveWatchTimeRuleSerializer,
    SecuritySettingsSerializer,
    SetOriginalDownloadSerializer,
    TimelineSerializer,
    VideoAnalyticsSerializer,
    VideoUsageSerializer,
    ViewerActionSerializer,
    ViewsSerializer,
    WarnSerializer,
    WatchTimeRuleSerializer,
    WatchTimeRulesSerializer,
    WatchTimeSerializer,
    envelope,
)

Perms = list[type[BasePermission]]
BASE: Perms = [IsAuthenticated, HasActiveOrganization]
ANALYTICS: Perms = [*BASE, requires(Capability.VIEW_ANALYTICS)]
SECURITY: Perms = [*BASE, requires(Capability.MANAGE_SECURITY)]

FILTERS = [
    OpenApiParameter("start", OpenApiTypes.DATE, description="First day (UTC). Default: 29 days ago"),
    OpenApiParameter("end", OpenApiTypes.DATE, description="Last day (UTC), included. Default: today"),
    OpenApiParameter("folder", OpenApiTypes.INT, description="Folder id, subfolders included"),
    OpenApiParameter("video", OpenApiTypes.STR, description="Video id"),
    OpenApiParameter("user_id", OpenApiTypes.STR, description="The OTP's userId"),
]  # fmt: skip
RANGE_ONLY = FILTERS[:2]


def _org(request: Request) -> Organization:
    return cast(Organization, request.organization)  # type: ignore[attr-defined]


def _user(request: Request) -> User:
    return cast(User, request.user)


def _split(view: APIView, read: Perms, write: Perms) -> list[BasePermission]:
    chosen = read if view.request.method in ("GET", "HEAD", "OPTIONS") else write
    return [p() for p in chosen]


def _require(org: Organization, feature: str) -> None:
    if not gating.has(org, feature):
        plan = gating.required_plan(feature)
        name = plan["name"] if plan else "a higher"
        raise ServiceError(
            "plan_feature_unavailable",
            f"Your plan doesn't include this. Upgrade to the {name} plan or above.",
            402,
        )


# ============================================================================= heartbeat


class BeaconJSONParser(JSONParser):
    """JSON sent as text/plain, which ``navigator.sendBeacon`` can post cross-origin without a
    preflight (for the last heartbeat when the page closes)."""

    media_type = "text/plain"


class HeartbeatView(APIView):
    """The player reports playback every ``ANALYTICS_HEARTBEAT_INTERVAL`` seconds."""

    authentication_classes: list[Any] = []
    parser_classes = [JSONParser, BeaconJSONParser]
    permission_classes = [AllowAny]
    throttle_classes: list[Any] = []  # one token bucket per session instead (below)

    @extend_schema(
        operation_id="playback_heartbeat",
        request=HeartbeatSerializer,
        responses={200: HeartbeatResponseSerializer},
        tags=["Playback"],
    )
    def post(self, request: Request) -> Response:
        from apps.playback import sessions

        data = dict(request.data) if isinstance(request.data, dict) else {}
        header = request.headers.get("Authorization", "")
        if not data.get("sessionToken") and header.lower().startswith("bearer "):
            data["sessionToken"] = header[7:].strip()
        serializer = HeartbeatSerializer(data=data)
        serializer.is_valid(raise_exception=True)
        d = serializer.validated_data
        token = d["sessionToken"]
        session = sessions.lookup(token)
        if session is None or not session.get("sid"):
            raise ServiceError("session_invalid", "The playback session has expired.", 401)
        decision = ratelimit.take(f"hb:{session['sid']}", "heartbeat")
        if not decision.allowed:
            return Response(
                {"code": "rate_limited", "message": "Too many heartbeats for this session."},
                status=429,
                headers={"Retry-After": str(decision.retry_after)},
            )
        interval = int(settings.ANALYTICS_HEARTBEAT_INTERVAL)
        no_store = {"Cache-Control": "no-store"}
        entity = piracy.session_blocked(session)
        if entity is not None:
            sessions.revoke(token)
            stop = {"code": "blocked", "message": "Playback was stopped for this viewer."}
            return Response({"interval": interval, "stop": stop}, headers=no_store)
        ingest.heartbeat(session, d)
        signals = d.get("signals") or {}
        piracy.client_signals(session, signals, request.headers.get("User-Agent", ""))
        if d["event"] in ("start", "heartbeat"):
            piracy.check_sharing(session)
        return Response({"interval": interval, "stop": None}, headers=no_store)


class IntegrityView(APIView):
    """A mobile SDK's app integrity verdict for its playback session (``apps.analytics.integrity``).
    In stub mode it is recorded as an ``app_integrity`` security event, verdict ``unverified``."""

    authentication_classes: list[Any] = []
    permission_classes = [AllowAny]
    throttle_classes: list[Any] = []  # the session's heartbeat bucket instead (below)

    @extend_schema(
        operation_id="playback_integrity",
        request=IntegritySerializer,
        responses={200: IntegrityResponseSerializer},
        tags=["Playback"],
    )
    def post(self, request: Request) -> Response:
        from apps.playback import sessions

        data = dict(request.data) if isinstance(request.data, dict) else {}
        header = request.headers.get("Authorization", "")
        if not data.get("sessionToken") and header.lower().startswith("bearer "):
            data["sessionToken"] = header[7:].strip()
        serializer = IntegritySerializer(data=data)
        serializer.is_valid(raise_exception=True)
        d = serializer.validated_data
        session = sessions.lookup(d.get("sessionToken", ""))
        if session is None or not session.get("sid"):
            raise ServiceError("session_invalid", "The playback session has expired.", 401)
        decision = ratelimit.take(f"hb:{session['sid']}", "heartbeat")
        if not decision.allowed:
            return Response(
                {"code": "rate_limited", "message": "Too many requests for this session."},
                status=429,
                headers={"Retry-After": str(decision.retry_after)},
            )
        answer = integrity.record(
            session, platform=d["platform"], token=d["token"], app_id=d.get("appId", "")
        )
        return Response(answer, headers={"Cache-Control": "no-store"})


# ============================================================================= analytics tabs


class OverviewView(APIView):
    permission_classes = ANALYTICS

    @extend_schema(responses=envelope("AnalyticsOverviewResponse", OverviewSerializer()))
    def get(self, request: Request) -> Response:
        org = _org(request)
        return Response(queries.envelope(org, None, lambda: queries.overview(org), dict))


def _tab(
    name: str, serializer: Any, build: Any, feature: str | None = None, sample: Any = dict
) -> type[APIView]:
    class _View(APIView):
        permission_classes = ANALYTICS

        @extend_schema(
            parameters=FILTERS,
            responses=envelope(f"Analytics{name}Response", serializer),
            operation_id=f"analytics_{name.lower()}",
        )
        def get(self, request: Request) -> Response:
            org = _org(request)
            q = queries.parse(org, request.query_params)
            return Response(queries.envelope(org, feature, lambda: build(org, q), sample))

    _View.__name__ = f"Analytics{name}View"
    _View.__qualname__ = _View.__name__
    return _View


BandwidthView = _tab("Bandwidth", BandwidthSerializer(), queries.bandwidth)
VideoUsageView = _tab("VideoUsage", VideoUsageSerializer(), queries.video_usage)
ViewsView = _tab("Views", ViewsSerializer(), queries.views)
WatchTimeView = _tab(
    "WatchTime", WatchTimeSerializer(), queries.watch_time, gating.PER_USER, samples.watch_time
)
DevicesView = _tab("Devices", DevicesSerializer(), queries.devices)
BlockedView = _tab("Blocked", BlockedSerializer(), queries.blocked, gating.PIRACY, samples.blocked)


class VideoAnalyticsView(APIView):
    permission_classes = ANALYTICS

    @extend_schema(
        parameters=[p for p in FILTERS if p.name != "video"],
        responses=envelope("AnalyticsVideoResponse", VideoAnalyticsSerializer()),
    )
    def get(self, request: Request, video_id: str) -> Response:
        org = _org(request)
        video = Video.objects.filter(public_id=video_id).first()
        if video is None:
            raise ServiceError("video_not_found", "No video with this id.", 404)
        params = {k: v for k, v in request.query_params.items() if k != "video"}
        q = queries.parse(org, params)
        return Response(
            queries.envelope(org, None, lambda: queries.video_detail(org, q, video), dict)
        )


# ============================================================================= piracy tracker


class PiracySummaryView(APIView):
    permission_classes = ANALYTICS

    @extend_schema(
        parameters=RANGE_ONLY,
        responses=envelope("PiracySummaryResponse", PiracySummarySerializer()),
    )
    def get(self, request: Request) -> Response:
        org = _org(request)
        q = queries.parse(org, request.query_params)

        def build() -> dict[str, Any]:
            return {
                "range": q.range(),
                **piracy.summary(org, q.filters.start, q.filters.end),
            }

        return Response(queries.envelope(org, gating.PIRACY, build, samples.piracy_summary))


def _viewer_rows(request: Request, org: Organization, q: queries.Query) -> list[dict[str, Any]]:
    rows = piracy.viewers_table(org, q.filters.start, q.filters.end)
    priority = request.query_params.get("priority")
    if priority:
        rows = [r for r in rows if r["priority"] == priority]
    search = (request.query_params.get("q") or "").strip().lower()
    if search:
        rows = [r for r in rows if search in r["viewer"].lower() or search in r["ip"]]
    return rows


VIEWER_PARAMS = [
    *RANGE_ONLY,
    OpenApiParameter("priority", OpenApiTypes.STR, enum=["none", "low", "medium", "high"]),
    OpenApiParameter("q", OpenApiTypes.STR, description="Search userIds and IP addresses"),
]


class PiracyViewersView(APIView):
    """Viewers with findings, highest severity first."""

    permission_classes = ANALYTICS

    @extend_schema(
        parameters=[
            *VIEWER_PARAMS,
            OpenApiParameter("page", OpenApiTypes.INT),
            OpenApiParameter("limit", OpenApiTypes.INT, description="Up to 200, default 50"),
        ],
        responses=envelope("PiracyViewersResponse", PiracyViewersSerializer()),
    )
    def get(self, request: Request) -> Response:
        org = _org(request)
        q = queries.parse(org, request.query_params)
        try:
            page = max(1, int(request.query_params.get("page") or 1))
            limit = min(200, max(1, int(request.query_params.get("limit") or 50)))
        except ValueError as exc:
            raise ServiceError("invalid", "page and limit are numbers.") from exc

        def build() -> dict[str, Any]:
            rows = _viewer_rows(request, org, q)
            return {
                "range": q.range(),
                "count": len(rows),
                "page": page,
                "limit": limit,
                "rows": rows[(page - 1) * limit : page * limit],
            }

        def sample() -> dict[str, Any]:
            rows = samples.piracy_viewers()
            return {"range": q.range(), "count": len(rows), "page": 1, "limit": limit, "rows": rows}

        return Response(queries.envelope(org, gating.PIRACY, build, sample))


class PiracyTimelineView(APIView):
    """One viewer's sessions, findings and the team's actions, newest first."""

    permission_classes = ANALYTICS

    @extend_schema(
        parameters=[
            OpenApiParameter("viewer", OpenApiTypes.STR, required=True, description="userId, or ip:<address>"),
            *RANGE_ONLY,
        ],
        responses=TimelineSerializer,
    )  # fmt: skip
    def get(self, request: Request) -> Response:
        org = _org(request)
        _require(org, gating.PIRACY)
        viewer = (request.query_params.get("viewer") or "").strip()[:140]
        if not viewer:
            raise ServiceError("invalid", "Pass viewer: a userId, or ip:<address>.")
        q = queries.parse(org, request.query_params, default_days=90)
        data = piracy.timeline(org, viewer, q.filters.start, q.filters.end)
        data["blocks"] = BlockedEntitySerializer(data["blocks"], many=True).data
        return Response({"range": q.range(), **data})


class PiracyExportView(APIView):
    """The viewers table as CSV (same filters)."""

    permission_classes = ANALYTICS

    @extend_schema(parameters=VIEWER_PARAMS, responses={(200, "text/csv"): OpenApiTypes.STR})
    def get(self, request: Request) -> HttpResponse:
        org = _org(request)
        _require(org, gating.PIRACY)
        q = queries.parse(org, request.query_params)
        rows = _viewer_rows(request, org, q)
        out = io.StringIO()
        writer = csv.writer(out)
        writer.writerow(
            [
                "viewer",
                "user_id",
                "ip",
                "priority",
                "score",
                "blocked_sessions",
                "findings",
                "top_reason",
                "countries",
                "last_seen",
                "blocked",
                "warned",
            ]
        )
        for r in rows:
            writer.writerow(
                [
                    _cell(r["viewer"]),
                    _cell(r["user_id"]),
                    r["ip"],
                    r["priority"],
                    r["score"],
                    r["blocked_sessions"],
                    r["findings"],
                    r["top_reason_label"],
                    " ".join(r["countries"]),
                    r["last_seen"].isoformat(),
                    "yes" if r["blocked"] else "no",
                    "yes" if r["warned"] else "no",
                ]
            )
        name = f"piracy-{q.filters.start}-to-{q.filters.end}.csv"
        return HttpResponse(
            out.getvalue(),
            content_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="{name}"'},
        )


def _cell(value: str) -> str:
    """userIds come from customers' servers: stop spreadsheets reading them as formulas."""
    return f"'{value}" if value[:1] in ("=", "+", "-", "@", "\t", "\r") else value


class BlocksView(APIView):
    def get_permissions(self) -> list[BasePermission]:
        return _split(self, ANALYTICS, SECURITY)

    @extend_schema(
        parameters=[OpenApiParameter("all", OpenApiTypes.BOOL, description="Include ended blocks")],
        responses=BlockedEntitySerializer(many=True),
    )
    def get(self, request: Request) -> Response:
        rows = BlockedEntity.objects.select_related("created_by")
        if request.query_params.get("all") not in ("1", "true"):
            rows = rows.filter(piracy.active_blocks())
        return Response(BlockedEntitySerializer(rows[:500], many=True).data)

    @extend_schema(request=CreateBlockSerializer, responses={201: BlockedEntitySerializer})
    def post(self, request: Request) -> Response:
        serializer = CreateBlockSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        d = serializer.validated_data
        entity = piracy.block(
            _org(request),
            d["type"],
            d["value"],
            d["reason"],
            hours=d["hours"],
            user=_user(request),
            request=request,
        )
        return Response(BlockedEntitySerializer(entity).data, status=status.HTTP_201_CREATED)


class BlockView(APIView):
    permission_classes = SECURITY

    @extend_schema(request=None, responses={204: None})
    def delete(self, request: Request, pk: int) -> Response:
        entity = get_object_or_404(BlockedEntity.objects.all(), pk=pk)
        piracy.unblock(entity, user=_user(request), request=request)
        return Response(status=status.HTTP_204_NO_CONTENT)


class WarnView(APIView):
    """Record a warning about a viewer (nothing is enforced)."""

    permission_classes = SECURITY

    @extend_schema(request=WarnSerializer, responses={201: ViewerActionSerializer})
    def post(self, request: Request) -> Response:
        serializer = WarnSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        d = serializer.validated_data
        action = piracy.warn(
            _org(request), d["viewer"].strip(), d["note"], user=_user(request), request=request
        )
        body = {
            "id": action.pk,
            "kind": action.kind,
            "viewer": action.viewer,
            "note": action.note,
            "created_at": action.created_at,
        }
        return Response(body, status=status.HTTP_201_CREATED)


class PiracySettingsView(APIView):
    def get_permissions(self) -> list[BasePermission]:
        return _split(self, ANALYTICS, SECURITY)

    @extend_schema(responses=PiracySettingsSerializer)
    def get(self, request: Request) -> Response:
        return Response(PiracySettingsSerializer(piracy.settings_row(_org(request))).data)

    @extend_schema(request=PiracySettingsSerializer, responses=PiracySettingsSerializer)
    def put(self, request: Request) -> Response:
        org = _org(request)
        row = piracy.settings_row(org)
        serializer = PiracySettingsSerializer(row, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        row = piracy.save_settings(
            org, dict(serializer.validated_data), user=_user(request), request=request
        )
        return Response(PiracySettingsSerializer(row).data)


# ----------------------------------------------------------------------------- watch-time rules


def _flagged(org: Organization) -> dict[int, int]:
    """Viewers each watch-time rule has flagged."""
    viewers: dict[int, set[str]] = {}
    for detail, viewer in PiracyFinding.objects.filter(rule="watch_time").values_list(
        "detail", "viewer"
    ):
        rule_id = (detail or {}).get("ruleId")
        if isinstance(rule_id, int):
            viewers.setdefault(rule_id, set()).add(viewer)
    return {rule_id: len(names) for rule_id, names in viewers.items()}


def _folder(folder_id: int) -> Folder:
    folder = Folder.objects.filter(pk=folder_id).first()
    if folder is None:
        raise ServiceError("folder_not_found", "No folder with this id.", 404)
    return folder


class WatchRulesView(APIView):
    def get_permissions(self) -> list[BasePermission]:
        return _split(self, ANALYTICS, SECURITY)

    @extend_schema(
        responses=envelope("WatchTimeRulesResponse", WatchTimeRulesSerializer()),
        operation_id="piracy_watch_rules_list",
    )
    def get(self, request: Request) -> Response:
        org = _org(request)

        def build() -> dict[str, Any]:
            rules = WatchTimeRule.objects.select_related("folder")
            context = {"flagged": _flagged(org)}
            return {"rules": WatchTimeRuleSerializer(rules, many=True, context=context).data}

        return Response(
            queries.envelope(
                org, gating.WATCH_RULES, build, lambda: {"rules": samples.watch_rules()}
            )
        )

    @extend_schema(request=SaveWatchTimeRuleSerializer, responses={201: WatchTimeRuleSerializer})
    def post(self, request: Request) -> Response:
        org = _org(request)
        _require(org, gating.WATCH_RULES)
        serializer = SaveWatchTimeRuleSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        d = serializer.validated_data
        if WatchTimeRule.objects.count() >= WatchTimeRule.MAX_PER_ORG:
            raise ServiceError("rule_limit", f"Up to {WatchTimeRule.MAX_PER_ORG} rules.", 409)
        rule = WatchTimeRule.objects.create(
            organization=org,
            name=d["name"].strip(),
            folder=_folder(d["folder_id"]),
            allowed_seconds=d["allowed_seconds"],
            window_days=d["window_days"],
            auto_block=d["auto_block"],
            enabled=d["enabled"],
            created_by=_user(request),
        )
        return Response(WatchTimeRuleSerializer(rule).data, status=status.HTTP_201_CREATED)


class WatchRuleView(APIView):
    def get_permissions(self) -> list[BasePermission]:
        return _split(self, ANALYTICS, SECURITY)

    def _get(self, request: Request, pk: int) -> WatchTimeRule:
        _require(_org(request), gating.WATCH_RULES)
        return get_object_or_404(WatchTimeRule.objects.select_related("folder"), pk=pk)

    @extend_schema(responses=WatchTimeRuleSerializer)
    def get(self, request: Request, pk: int) -> Response:
        rule = self._get(request, pk)
        context = {"flagged": _flagged(_org(request))}
        return Response(WatchTimeRuleSerializer(rule, context=context).data)

    @extend_schema(
        request=SaveWatchTimeRuleSerializer(partial=True), responses=WatchTimeRuleSerializer
    )
    def patch(self, request: Request, pk: int) -> Response:
        rule = self._get(request, pk)
        serializer = SaveWatchTimeRuleSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        d = dict(serializer.validated_data)
        if "folder_id" in d:
            rule.folder = _folder(d.pop("folder_id"))
        if "name" in d:
            d["name"] = d["name"].strip()
        for name, value in d.items():
            setattr(rule, name, value)
        rule.save()
        return Response(WatchTimeRuleSerializer(rule).data)

    @extend_schema(request=None, responses={204: None})
    def delete(self, request: Request, pk: int) -> Response:
        self._get(request, pk).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


# ============================================================================= security settings


def _security_body(row: SecuritySettings) -> dict[str, Any]:
    until = row.original_download_until
    enabled = bool(until and until > timezone.now())
    by = row.original_download_enabled_by
    return {
        "domains": row.domains,
        "override_whitelists": row.override_whitelists,
        "country_mode": row.country_mode,
        "countries": row.countries,
        "ip_mode": row.ip_mode,
        "ips": row.ips,
        "original_download": {
            "enabled": enabled,
            "expires_at": until if enabled else None,
            "enabled_by": by.display_name if enabled and by else None,
        },
    }


class SecuritySettingsView(APIView):
    permission_classes = SECURITY

    @extend_schema(responses=SecuritySettingsSerializer)
    def get(self, request: Request) -> Response:
        return Response(_security_body(security.settings_row(_org(request))))

    @extend_schema(request=SecuritySettingsSerializer, responses=SecuritySettingsSerializer)
    def put(self, request: Request) -> Response:
        serializer = SecuritySettingsSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        row = security.save(
            _org(request), dict(serializer.validated_data), user=_user(request), request=request
        )
        return Response(_security_body(row))


class OriginalDownloadView(APIView):
    """Turn original-file downloads on for 24 hours (the admins are emailed), or off."""

    permission_classes = SECURITY

    @extend_schema(request=SetOriginalDownloadSerializer, responses=SecuritySettingsSerializer)
    def post(self, request: Request) -> Response:
        serializer = SetOriginalDownloadSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        row = security.set_original_download(
            _org(request),
            serializer.validated_data["enabled"],
            user=_user(request),
            request=request,
        )
        return Response(_security_body(row))


class FairPlayView(APIView):
    """FairPlay status (provider, plan, certificate) and the Apple certificate, stored encrypted."""

    permission_classes = SECURITY
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    @extend_schema(responses=FairPlayStatusSerializer)
    def get(self, request: Request) -> Response:
        row = SecuritySettings.objects.first()
        return Response(security.fairplay_status(_org(request), row))

    @extend_schema(request=FairPlayUploadSerializer, responses=FairPlayStatusSerializer)
    def post(self, request: Request) -> Response:
        serializer = FairPlayUploadSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        upload = serializer.validated_data["certificate"]
        if upload.size > security.MAX_CERTIFICATE_BYTES:
            raise ServiceError("invalid_certificate", "Certificates are 1 byte to 64 KB.")
        row = security.upload_fairplay(
            _org(request), upload.read(), upload.name or "", user=_user(request), request=request
        )
        return Response(security.fairplay_status(_org(request), row))

    @extend_schema(request=None, responses=FairPlayStatusSerializer)
    def delete(self, request: Request) -> Response:
        security.delete_fairplay(_org(request), user=_user(request), request=request)
        return Response(security.fairplay_status(_org(request), SecuritySettings.objects.first()))
