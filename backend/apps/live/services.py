"""Live streams: configuration, the broadcast state machine, health and webhooks.

State machine (``LiveStream.status``)::

    scheduled --start--> idle --encoder ready--> live --encoder gone / stop--> ended
        ^                  ^                                                    |
        +-- (create with   +------------------------start------------------------+
             scheduled_at)

* ``authorize`` is MediaMTX's HTTP auth hook. A publish is accepted only on ``live/{stream id}``
  with that stream's key, while the organization has live in its plan and the stream is idle or
  live (or ended by a dropped connection less than ``LIVE_RECONNECT_GRACE`` seconds ago, so an
  encoder's automatic reconnect works). Reads are allowed from the internal network only (the
  transcoder), and everything else is refused.
* ``on_ready`` runs when MediaMTX has the stream (``runOnReady``, through the transcoder): the
  stream goes live, a ``LiveSession`` starts with its own content key, ``live:started`` is emitted
  and the transcoder gets its job (ladder, segment length, key, output prefix).
* ``on_not_ready`` (``runOnNotReady``) and ``stop`` end the session, emit ``live:ended`` and,
  when recording, queue ``workers.live.record_session``.

Every function here works without an active tenant (hooks and websockets have none), so queries use
``unscoped`` with the stream's organization.
"""

from __future__ import annotations

import hmac
import ipaddress
import re
from datetime import datetime, timedelta
from typing import TYPE_CHECKING, Any
from urllib.parse import parse_qs

import structlog
from django.conf import settings
from django.core.cache import cache
from django.db import transaction
from django.http import HttpRequest
from django.utils import timezone

from apps.analytics import liveness
from apps.core import audit
from apps.core.exceptions import ServiceError
from apps.core.realtime import notify_org
from apps.license.keys import generate_key, unwrap, wrap
from apps.license.models import ContentKey
from apps.playback import rules, watermark
from apps.playback.models import PlayerProfile, WatermarkTemplate
from apps.videos import storage

from . import encoding, gating, mediamtx
from .models import MAX_DVR_WINDOW, MAX_SLOW_MODE, ChatMode, LatencyMode, LiveSession, LiveStatus
from .models import LiveStream as Stream

if TYPE_CHECKING:
    from apps.accounts.models import Organization, User

log = structlog.get_logger(__name__)

PATH = re.compile(r"^live/([0-9a-f]{32})$")
MAX_STREAMS = 200
MAX_HEALTH_SAMPLES = 90  # 15 minutes at one sample every 10 seconds
LOST_AFTER_MISSES = 3
LIVE_KEY_VERSION = 1


def bad(code: str, message: str, status: int = 400) -> ServiceError:
    return ServiceError(code, message, status)


# ============================================================================= configuration


def get_stream(public_id: str) -> Stream:
    """A stream of the active organization, or 404 ``stream_not_found``."""
    stream = Stream.objects.filter(public_id=public_id).first()
    if stream is None:
        raise bad("stream_not_found", "No live stream with this id.", 404)
    return stream


def active_session(stream: Stream) -> LiveSession | None:
    return LiveSession.unscoped.filter(stream=stream, status=LiveSession.Status.ACTIVE).first()


def ingest_for(stream: Stream, key: str | None = None) -> encoding.Ingest:
    """Ingest URLs with the real key (right after create or rotate) or the masked one."""
    return encoding.ingest(
        str(settings.LIVE_RTMP_INGEST_URL),
        str(settings.LIVE_SRT_INGEST_URL),
        stream.public_id,
        key if key is not None else encoding.masked_key(stream.key_hint),
    )


def _int_or_none(value: Any) -> int | None:
    if value in (None, ""):
        return None
    try:
        return int(value)
    except (TypeError, ValueError):
        return -1


def _apply(stream: Stream, data: dict[str, Any], access: gating.LiveAccess) -> None:
    """Validate and set the fields present in ``data`` (snake_case)."""
    org_id = stream.organization_id
    live = stream.status == LiveStatus.LIVE
    if live:
        locked = {"latency_mode", "dvr_enabled", "dvr_window", "record"} & set(data)
        changed = [f for f in locked if data[f] != getattr(stream, f)]
        if changed:
            raise bad(
                "stream_live",
                "Latency, DVR and recording can't change while the stream is live.",
                409,
            )
    if "title" in data:
        title = " ".join(str(data["title"]).split())
        if len(title) < 4:
            raise bad("invalid_title", "Give the stream a title of at least 4 characters.")
        stream.title = title[:255]
    if "description" in data:
        stream.description = str(data["description"] or "")[:5000]
    if "chat_mode" in data:
        if data["chat_mode"] not in ChatMode.values:
            raise bad("invalid_chat_mode", "Chat mode is anonymous, authenticated or off.")
        if data["chat_mode"] != ChatMode.OFF:
            gating.require_feature(access, gating.CHAT, "Live chat")
        stream.chat_mode = data["chat_mode"]
    if "slow_mode_seconds" in data:
        stream.slow_mode_seconds = _slow_mode(data["slow_mode_seconds"])
    if "latency_mode" in data:
        if data["latency_mode"] not in LatencyMode.values:
            raise bad("invalid_latency_mode", "Latency mode is low or normal.")
        if data["latency_mode"] == LatencyMode.LOW:
            gating.require_feature(access, gating.LATENCY, "Low-latency mode")
        stream.latency_mode = data["latency_mode"]
    if "dvr_enabled" in data:
        if data["dvr_enabled"]:
            gating.require_feature(access, gating.DVR, "DVR")
        stream.dvr_enabled = bool(data["dvr_enabled"])
    if "dvr_window" in data:
        window = _int_or_none(data["dvr_window"])
        if window is None or not 60 <= window <= MAX_DVR_WINDOW:
            raise bad("invalid_dvr_window", "The DVR window is 60 seconds to 4 hours.")
        stream.dvr_window = window
    if "record" in data:
        if data["record"]:
            gating.require_feature(access, gating.RECORDING, "Recording to VOD")
        stream.record = bool(data["record"])
    if "player" in data:
        pk = _int_or_none(data["player"])
        if pk is None:
            stream.player = None
        else:
            profile = PlayerProfile.unscoped.filter(organization_id=org_id, pk=pk).first()
            if profile is None:
                raise bad("player_not_found", "No player profile with this id.", 404)
            stream.player = profile
    if "domains" in data:
        try:
            stream.domains = rules.parse_domains(data["domains"])
        except rules.RuleError as exc:
            raise bad("invalid_rules", str(exc)) from exc
    if "ip_geo" in data:
        try:
            stream.ip_geo = rules.parse_ip_geo(data["ip_geo"])
        except rules.RuleError as exc:
            raise bad("invalid_rules", str(exc)) from exc
    if "watermark" in data:
        try:
            stream.watermark = watermark.parse(data["watermark"])
        except watermark.WatermarkError as exc:
            raise bad("invalid_watermark", str(exc)) from exc
    if "watermark_template_id" in data:
        pk = _int_or_none(data["watermark_template_id"])
        if pk is None:
            stream.watermark_template = None
        else:
            template = WatermarkTemplate.unscoped.filter(organization_id=org_id, pk=pk).first()
            if template is None:
                raise bad(
                    "watermark_template_not_found", "No watermark template with this id.", 404
                )
            stream.watermark_template = template
    if "scheduled_at" in data:
        when = data["scheduled_at"]
        if when is not None and not isinstance(when, datetime):
            raise bad("invalid_schedule", "Give the start time as an ISO 8601 date and time.")
        if live and when is not None:
            raise bad("stream_live", "A live stream can't be scheduled.", 409)
        if when is not None and when <= timezone.now() and stream.status != LiveStatus.SCHEDULED:
            raise bad("invalid_schedule", "Schedule the stream for a time in the future.")
        stream.scheduled_at = when
        if when is not None and stream.status in (LiveStatus.IDLE, LiveStatus.ENDED):
            stream.status = LiveStatus.SCHEDULED
        elif when is None and stream.status == LiveStatus.SCHEDULED:
            stream.status = LiveStatus.IDLE


def _slow_mode(value: Any) -> int:
    seconds = _int_or_none(value)
    if seconds is None:
        return 0
    if not 0 <= seconds <= MAX_SLOW_MODE:
        raise bad("invalid_slow_mode", f"Slow mode is 0 to {MAX_SLOW_MODE} seconds.")
    return seconds


def create_stream(
    org: Organization,
    user: User | None,
    data: dict[str, Any],
    request: HttpRequest | None = None,
) -> tuple[Stream, str]:
    """A new stream and its key (shown once)."""
    access = gating.require(org)
    if Stream.unscoped.filter(organization=org).count() >= MAX_STREAMS:
        raise bad("stream_limit", f"An account can have up to {MAX_STREAMS} live streams.", 409)
    key = encoding.new_stream_key()
    stream = Stream(
        organization=org,
        created_by=user,
        key_hash=encoding.key_hash(key),
        key_hint=encoding.key_hint(key),
        record=access.has(gating.RECORDING),
        chat_mode=ChatMode.ANONYMOUS if access.has(gating.CHAT) else ChatMode.OFF,
    )
    stream.title = ""
    defaults = {"chat_mode": stream.chat_mode, "record": stream.record}
    _apply(stream, {**defaults, **data, "title": data.get("title", "")}, access)
    stream.save()
    audit.record(
        organization=org, actor=user, action="live.created", target=stream, request=request
    )
    return stream, key


def update_stream(stream: Stream, data: dict[str, Any]) -> Stream:
    access = gating.require(stream.organization)
    before = (stream.chat_mode, stream.slow_mode_seconds)
    _apply(stream, data, access)
    stream.save()
    if (stream.chat_mode, stream.slow_mode_seconds) != before:
        from . import chat

        chat.settings_changed(stream)
    publish_status(stream)
    return stream


def rotate_key(stream: Stream, user: User | None, request: HttpRequest | None = None) -> str:
    """A new key; the old one stops working for new connections at once. A broadcast already
    running is not interrupted."""
    key = encoding.new_stream_key()
    stream.key_hash = encoding.key_hash(key)
    stream.key_hint = encoding.key_hint(key)
    stream.key_rotated_at = timezone.now()
    stream.save(update_fields=["key_hash", "key_hint", "key_rotated_at", "updated_at"])
    audit.record(
        organization=stream.organization,
        actor=user,
        action="live.key_rotated",
        target=stream,
        request=request,
    )
    return key


def start_stream(stream: Stream) -> Stream:
    """Ready the stream for the encoder: scheduled and ended streams become idle."""
    gating.require(stream.organization)
    if stream.status != LiveStatus.LIVE:
        stream.status = LiveStatus.IDLE
        stream.end_reason = ""
        stream.save(update_fields=["status", "end_reason", "updated_at"])
        publish_status(stream)
    return stream


def stop_stream(
    stream: Stream, user: User | None = None, request: HttpRequest | None = None
) -> Stream:
    """Disconnect the encoder (through the MediaMTX API) and end the stream. An idle or scheduled
    stream is ended too, so the encoder can't connect until it is started again."""
    if stream.status == LiveStatus.LIVE and not stream.is_sample:
        try:
            mediamtx.kick_path(stream.path)
        except mediamtx.MediaMtxError as exc:
            log.warning("live.kick_failed", stream=stream.pk, error=str(exc))
    session = active_session(stream)
    if session is not None:
        end_session(session, "stopped")
        stream.refresh_from_db()
    elif stream.status != LiveStatus.ENDED:
        stream.status = LiveStatus.ENDED
        stream.ended_at = timezone.now()
        stream.end_reason = "stopped"
        stream.save(update_fields=["status", "ended_at", "end_reason", "updated_at"])
        publish_status(stream)
    if user is not None or request is not None:
        audit.record(
            organization=stream.organization,
            actor=user,
            action="live.stopped",
            target=stream,
            request=request,
        )
    return stream


def delete_stream(stream: Stream, user: User | None, request: HttpRequest | None = None) -> None:
    """Delete a stream that is not live. Its recordings stay in the video library."""
    if stream.status == LiveStatus.LIVE:
        raise bad("stream_live", "Stop the stream before deleting it.", 409)
    org, pk, public_id = stream.organization, stream.pk, stream.public_id
    stream.delete()
    audit.record(
        organization=org,
        actor=user,
        action="live.deleted",
        request=request,
        stream=public_id,
    )

    def _cleanup() -> None:
        from workers.live import delete_live_prefix

        delete_live_prefix.delay(f"live/{pk}/")

    transaction.on_commit(_cleanup)


# ============================================================================= ingest hooks


def stream_for_path(path: str) -> Stream | None:
    match = PATH.match(path or "")
    if match is None:
        return None
    return Stream.unscoped.select_related("organization").filter(public_id=match.group(1)).first()


def _key_from(body: dict[str, Any]) -> str:
    password = str(body.get("password") or "")
    if password:
        return password
    query = parse_qs(str(body.get("query") or ""))
    for name in ("key", "pass"):
        values = query.get(name)
        if values and values[0]:
            return values[0]
    return ""


def internal_address(ip: str) -> bool:
    try:
        address = ipaddress.ip_address(ip)
    except ValueError:
        return False
    for network in settings.LIVE_READ_NETWORKS:
        try:
            if address in ipaddress.ip_network(network, strict=False):
                return True
        except ValueError:
            continue
    return False


def _reconnecting(stream: Stream) -> bool:
    grace = int(settings.LIVE_RECONNECT_GRACE)
    return bool(
        stream.status == LiveStatus.ENDED
        and stream.end_reason == "disconnected"
        and stream.ended_at
        and stream.ended_at > timezone.now() - timedelta(seconds=grace)
    )


def authorize(body: dict[str, Any]) -> tuple[bool, str]:
    """MediaMTX's auth hook. Returns ``(allowed, reason)``; refused requests are logged."""
    action = str(body.get("action") or "")
    path = str(body.get("path") or "")
    ip = str(body.get("ip") or "")
    if action == "read":
        if settings.LIVE_INTERNAL_READS and internal_address(ip):
            return True, "internal_read"
        return _refused("read_refused", action, path, ip)
    if action != "publish":
        return _refused("action_refused", action, path, ip)
    stream = stream_for_path(path)
    key = _key_from(body)
    if stream is None or not key:
        return _refused("unknown_stream", action, path, ip)
    if not hmac.compare_digest(stream.key_hash, encoding.key_hash(key)):
        return _refused("bad_key", action, path, ip)
    if stream.is_sample:
        return _refused("sample_stream", action, path, ip)
    if not stream.organization.is_active or not gating.allowed(stream.organization_id):
        return _refused("plan_inactive", action, path, ip)
    if stream.status == LiveStatus.SCHEDULED:
        return _refused("scheduled", action, path, ip)
    if stream.status == LiveStatus.ENDED and not _reconnecting(stream):
        return _refused("ended", action, path, ip)
    return True, "ok"


def _refused(reason: str, action: str, path: str, ip: str) -> tuple[bool, str]:
    log.info("live.auth_refused", reason=reason, action=action, path=path[:80], ip=ip)
    return False, reason


def _ladder(session: LiveSession, stream: Stream) -> list[encoding.LiveRendition]:
    info = session.source_info or {}
    width, height = int(info.get("width") or 1920), int(info.get("height") or 1080)
    return encoding.ladder(width, height)


def _session_key(session: LiveSession) -> tuple[ContentKey, bytes]:
    existing = ContentKey.unscoped.filter(live_session=session, package="hls").first()
    if existing is not None:
        return existing, unwrap(existing.encrypted_key, existing.wrapping)
    generated = generate_key()
    encrypted, wrapping = wrap(generated.key)
    row = ContentKey.unscoped.create(
        organization_id=session.organization_id,
        live_session=session,
        version=LIVE_KEY_VERSION,
        package="hls",
        kid=generated.kid,
        encrypted_key=encrypted,
        wrapping=wrapping,
        iv=generated.iv,
    )
    return row, generated.key


def key_uri(kid: str) -> str:
    return f"{str(settings.LICENSE_URL).rstrip('/')}/v1/keys/{kid}"


def job(stream: Stream, session: LiveSession) -> dict[str, Any]:
    """What the transcoder needs for this broadcast. Contains the content key: the hook is only
    reachable inside the backend network and needs ``LIVE_HOOK_SECRET``."""
    row, key = _session_key(session)
    renditions = _ladder(session, stream)
    seconds = session.segment_seconds
    return {
        "stream": stream.public_id,
        "session": session.pk,
        "run": session.transcoder_runs,
        "output": {"bucket": storage.media_bucket(), "prefix": session.prefix},
        "key": {"kid": row.kid, "key": key.hex(), "iv": row.iv, "uri": key_uri(row.kid)},
        "segmentSeconds": seconds,
        "playlistSize": encoding.playlist_size(seconds, stream.dvr_enabled, stream.dvr_window),
        "lowLatency": stream.latency_mode == LatencyMode.LOW,
        "renditions": [
            {"name": r.name, "width": r.width, "height": r.height, "bitrate": r.bitrate,
             "maxrate": r.maxrate}
            for r in renditions
        ],
        "hasAudio": bool((session.source_info or {}).get("hasAudio", True)),
        "record": session.record,
    }  # fmt: skip


class HookError(Exception):
    def __init__(self, code: str, status: int = 404) -> None:
        super().__init__(code)
        self.code = code
        self.status = status


def on_ready(
    path: str, source_id: str = "", source_type: str = "", source_info: dict[str, Any] | None = None
) -> dict[str, Any]:
    """The encoder is publishing: start (or resume) the broadcast and return the transcoder job.

    Called again with the same source when MediaMTX restarts a crashed transcoder; that resumes
    the same session (same key, a new ``run``)."""
    found = stream_for_path(path)
    if found is None:
        raise HookError("unknown_stream")
    started = False
    with transaction.atomic():
        stream = Stream.unscoped.select_for_update().get(pk=found.pk)
        session = active_session(stream)
        if session is not None and source_id and session.source_id not in ("", source_id):
            _end(session, stream, "replaced")
            session = None
        if session is None:
            access = gating.access(stream.organization)
            now = timezone.now()
            seconds = encoding.segment_seconds(stream.latency_mode)
            session = LiveSession.unscoped.create(
                organization_id=stream.organization_id,
                stream=stream,
                started_at=now,
                source_id=source_id[:64],
                source_type=source_type[:20],
                source_info=source_info or {},
                segment_seconds=seconds,
                record=bool(stream.record and access.has(gating.RECORDING)),
                recording_status=LiveSession.Recording.OFF,
            )
            session.prefix = f"live/{stream.pk}/{session.pk}/"
            stream.status = LiveStatus.LIVE
            stream.started_at = now
            stream.ended_at = None
            stream.end_reason = ""
            stream.save(
                update_fields=["status", "started_at", "ended_at", "end_reason", "updated_at"]
            )
            started = True
        elif source_info:
            session.source_info = source_info
        session.transcoder_runs += 1
        session.ladder = [
            {"name": r.name, "width": r.width, "height": r.height} for r in _ladder(session, stream)
        ]
        session.save()
        result = job(stream, session)
    if started:
        log.info("live.started", stream=stream.pk, session=session.pk)
        _announce(stream, session, "live:started")
    return result


def on_not_ready(path: str, source_id: str = "") -> bool:
    """The encoder left. Returns whether a broadcast was ended."""
    stream = stream_for_path(path)
    if stream is None:
        return False
    session = active_session(stream)
    if session is None:
        return False
    if source_id and session.source_id and source_id != session.source_id:
        return False  # a late hook for a publisher that was already replaced
    end_session(session, "disconnected")
    return True


def end_session(session: LiveSession, reason: str) -> None:
    with transaction.atomic():
        stream = Stream.unscoped.select_for_update().get(pk=session.stream_id)
        current = LiveSession.unscoped.select_for_update().get(pk=session.pk)
        if current.status != LiveSession.Status.ACTIVE:
            return
        _end(current, stream, reason)
    session.refresh_from_db()


def _end(session: LiveSession, stream: Stream, reason: str) -> None:
    """Inside a transaction, with both rows locked."""
    now = timezone.now()
    session.status = LiveSession.Status.ENDED
    session.ended_at = now
    session.end_reason = reason
    session.peak_viewers = max(session.peak_viewers, liveness.stream_viewers(stream.pk))
    if session.record:
        session.recording_status = LiveSession.Recording.PENDING
    session.save()
    if reason != "replaced":
        stream.status = LiveStatus.ENDED
        stream.ended_at = now
        stream.end_reason = reason
        stream.save(update_fields=["status", "ended_at", "end_reason", "updated_at"])
    log.info("live.ended", stream=stream.pk, session=session.pk, reason=reason)
    if session.record:
        pk = session.pk

        def _record() -> None:
            from workers.live import record_session

            record_session.apply_async(args=(pk,), countdown=10)

        transaction.on_commit(_record)
    _announce(stream, session, "live:ended")


# ============================================================================= announcements


def stream_payload(stream: Stream) -> dict[str, Any]:
    """The public API's stream object (``GET /v1/live/{id}``), also every live webhook's
    payload."""
    from .serializers import ApiLiveStreamSerializer

    return dict(ApiLiveStreamSerializer(stream).data)


def emit(stream: Stream, event: str, extra: dict[str, Any] | None = None) -> None:
    """Queue a live webhook once the change is committed."""
    from apps.developers import webhooks

    org_id, pk = stream.organization_id, stream.pk

    def _send() -> None:
        fresh = Stream.unscoped.filter(pk=pk).first()
        if fresh is None or not webhooks.subscribers(org_id, event):
            return
        webhooks.emit(org_id, event, {**stream_payload(fresh), **(extra or {})})

    transaction.on_commit(_send)


def publish_status(stream: Stream, session: LiveSession | None = None) -> None:
    """Tell open dashboards (notifications socket, org group) and the stream's chat."""
    payload = {
        "type": "live.status",
        "streamId": stream.public_id,
        "status": stream.status,
        "sessionId": session.pk if session else None,
    }
    org_id, pk, status = stream.organization_id, stream.pk, stream.status

    def _push() -> None:
        from . import chat

        notify_org(org_id, payload)
        chat.broadcast(pk, {"type": "stream_status", "status": status})

    transaction.on_commit(_push)


def _announce(stream: Stream, session: LiveSession, event: str) -> None:
    publish_status(stream, session)
    emit(stream, event, {"sessionId": session.pk})


# ============================================================================= health


def _issues(sample: dict[str, Any], first: bool) -> list[str]:
    issues = []
    if not first and not sample["bitrate_kbps"]:
        issues.append("no_data")
    kfi = sample.get("keyframe_interval")
    if kfi is not None and kfi > 4.05:
        issues.append("keyframe_interval")
    fps = sample.get("fps")
    if fps is not None and fps < 20:
        issues.append("low_fps")
    speed = sample.get("speed")
    if speed is not None and speed < 0.9:
        issues.append("transcoder_slow")
    return issues


def health_sample(
    session: LiveSession, path: dict[str, Any], now: datetime, viewers: int
) -> dict[str, Any]:
    """One sample from MediaMTX's view of the path plus what the transcoder reported."""
    received = int(path.get("bytesReceived") or 0)
    previous = cache.get(f"live-bytes:{session.pk}")
    cache.set(f"live-bytes:{session.pk}", (received, now.timestamp()), timeout=120)
    bitrate = 0
    if previous:
        delta_bytes = received - int(previous[0])
        delta_seconds = now.timestamp() - float(previous[1])
        if delta_seconds > 0 and delta_bytes >= 0:
            bitrate = int(delta_bytes * 8 / delta_seconds / 1000)
    stats = cache.get(f"live-stats:{session.pk}") or {}
    info = session.source_info or {}
    readers = path.get("readers") or []
    sample: dict[str, Any] = {
        "at": now.isoformat().replace("+00:00", "Z"),
        "bitrate_kbps": bitrate,
        "fps": stats.get("fps") or info.get("fps"),
        "keyframe_interval": info.get("keyframeInterval"),
        "readers": len(readers) if isinstance(readers, list) else int(readers or 0),
        "viewers": viewers,
        "speed": stats.get("speed"),
    }
    issues = _issues(sample, first=previous is None)
    sample["issues"] = issues
    sample["status"] = "bad" if "no_data" in issues else "warning" if issues else "good"
    return sample


def record_health(session: LiveSession, sample: dict[str, Any]) -> None:
    samples = [*(session.health or []), sample][-MAX_HEALTH_SAMPLES:]
    viewers = int(sample.get("viewers") or 0)
    LiveSession.unscoped.filter(pk=session.pk).update(
        health=samples,
        last_health_at=timezone.now(),
        peak_viewers=max(session.peak_viewers, viewers),
    )
    session.health = samples
    session.peak_viewers = max(session.peak_viewers, viewers)
    notify_org(
        session.organization_id,
        {
            "type": "live.health",
            "streamId": session.stream.public_id,
            "sessionId": session.pk,
            "sample": sample,
            "viewers": viewers,
            "peakViewers": session.peak_viewers,
        },
    )


def poll_health(now: datetime | None = None) -> int:
    """Celery Beat, every ``LIVE_HEALTH_SECONDS``: sample every live broadcast from MediaMTX, and
    end broadcasts whose path disappeared without a not-ready hook. Returns samples taken."""
    moment = now or timezone.now()
    sessions = list(
        LiveSession.unscoped.select_related("stream")
        .filter(status=LiveSession.Status.ACTIVE, stream__is_sample=False)
        .order_by("pk")
    )
    if not sessions:
        return 0
    try:
        paths = {p.get("name"): p for p in mediamtx.list_paths()}
    except mediamtx.MediaMtxError as exc:
        log.warning("live.health_unavailable", error=str(exc))
        return 0
    taken = 0
    for session in sessions:
        path = paths.get(session.stream.path)
        misses_key = f"live-miss:{session.pk}"
        if path is None or not path.get("ready"):
            misses = int(cache.get(misses_key) or 0) + 1
            cache.set(misses_key, misses, timeout=300)
            if misses >= LOST_AFTER_MISSES and session.started_at < moment - timedelta(seconds=30):
                end_session(session, "lost")
            continue
        cache.delete(misses_key)
        viewers = liveness.stream_viewers(session.stream_id)
        record_health(session, health_sample(session, path, moment, viewers))
        taken += 1
    return taken


def transcoder_stats(path: str, stats: dict[str, Any]) -> bool:
    """The transcoder reports its encode speed and frame rate every few seconds."""
    stream = stream_for_path(path)
    session = active_session(stream) if stream else None
    if session is None:
        return False
    clean: dict[str, Any] = {}
    for name in ("fps", "speed"):
        try:
            value = float(stats.get(name))  # type: ignore[arg-type]
        except (TypeError, ValueError):
            continue
        if 0 <= value < 1000:
            clean[name] = round(value, 2)
    cache.set(f"live-stats:{session.pk}", clean, timeout=60)
    return True


def viewers(stream: Stream) -> int:
    return liveness.stream_viewers(stream.pk) if stream.status == LiveStatus.LIVE else 0


# ============================================================================= tabs


def tab_filter(tab: str) -> dict[str, Any]:
    if tab == "scheduled":
        return {"status": LiveStatus.SCHEDULED}
    if tab == "past":
        return {"status": LiveStatus.ENDED}
    return {"status__in": [LiveStatus.LIVE, LiveStatus.IDLE]}
