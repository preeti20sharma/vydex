"""Shapes of the live API: the dashboard (``/api/app/live/``, snake_case) and the public API
(``/v1/live``, camelCase; also every ``live:*`` webhook payload)."""

from __future__ import annotations

from typing import Any

from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from . import chat, encoding, services
from .models import (
    MAX_DVR_WINDOW,
    MAX_SLOW_MODE,
    ChatMessage,
    ChatMode,
    ChatMute,
    LatencyMode,
    LiveSession,
    LiveStatus,
    LiveStream,
    Poll,
)

# ============================================================================= dashboard


class RtmpIngestSerializer(serializers.Serializer):
    server = serializers.CharField(help_text="OBS: Settings, Stream, Server")
    stream_key = serializers.CharField(
        help_text="OBS: Stream key (masked except right after create or rotate)"
    )
    url = serializers.CharField(help_text="Server and key in one URL, for encoders that take one")


class SrtIngestSerializer(serializers.Serializer):
    url = serializers.CharField()


class IngestSerializer(serializers.Serializer):
    rtmp = RtmpIngestSerializer()
    srt = SrtIngestSerializer()


def ingest_dict(ingest: encoding.Ingest) -> dict[str, Any]:
    return {
        "rtmp": {
            "server": ingest.rtmp_server,
            "stream_key": ingest.rtmp_stream_key,
            "url": ingest.rtmp_url,
        },
        "srt": {"url": ingest.srt_url},
    }


class RecordingVideoSerializer(serializers.Serializer):
    id = serializers.CharField(source="public_id")
    title = serializers.CharField()
    status = serializers.CharField()


class HealthSampleSerializer(serializers.Serializer):
    at = serializers.DateTimeField()
    bitrate_kbps = serializers.IntegerField(help_text="Ingest bitrate measured by MediaMTX")
    fps = serializers.FloatField(allow_null=True)
    keyframe_interval = serializers.FloatField(allow_null=True, help_text="Seconds; 2 is ideal")
    readers = serializers.IntegerField(help_text="MediaMTX readers (the transcoder counts as one)")
    viewers = serializers.IntegerField()
    speed = serializers.FloatField(allow_null=True, help_text="Transcoder speed; below 1 lags")
    status = serializers.ChoiceField(choices=["good", "warning", "bad"])
    issues = serializers.ListField(
        child=serializers.ChoiceField(
            choices=["no_data", "keyframe_interval", "low_fps", "transcoder_slow"]
        )
    )


class LiveSessionSerializer(serializers.ModelSerializer[LiveSession]):
    duration = serializers.FloatField(allow_null=True, read_only=True)
    video = RecordingVideoSerializer(allow_null=True, read_only=True)
    last_health = serializers.SerializerMethodField()

    class Meta:
        model = LiveSession
        fields = (
            "id",
            "status",
            "started_at",
            "ended_at",
            "end_reason",
            "duration",
            "peak_viewers",
            "ladder",
            "segment_seconds",
            "source_info",
            "record",
            "recording_status",
            "recording_error",
            "video",
            "last_health",
        )

    @extend_schema_field(HealthSampleSerializer(allow_null=True))
    def get_last_health(self, session: LiveSession) -> dict[str, Any] | None:
        samples = session.health or []
        return samples[-1] if samples else None


class LiveStreamSerializer(serializers.ModelSerializer[LiveStream]):
    id = serializers.CharField(source="public_id", read_only=True)
    player = serializers.IntegerField(source="player_id", allow_null=True, read_only=True)
    watermark_template = serializers.IntegerField(
        source="watermark_template_id", allow_null=True, read_only=True
    )
    stream_key_masked = serializers.SerializerMethodField()
    ingest = serializers.SerializerMethodField()
    viewers = serializers.SerializerMethodField()
    current_session = serializers.SerializerMethodField()
    last_session = serializers.SerializerMethodField()

    class Meta:
        model = LiveStream
        fields = (
            "id",
            "title",
            "description",
            "status",
            "scheduled_at",
            "chat_mode",
            "slow_mode_seconds",
            "dvr_enabled",
            "dvr_window",
            "record",
            "latency_mode",
            "player",
            "domains",
            "ip_geo",
            "watermark",
            "watermark_template",
            "is_sample",
            "started_at",
            "ended_at",
            "end_reason",
            "key_rotated_at",
            "created_at",
            "updated_at",
            "stream_key_masked",
            "ingest",
            "viewers",
            "current_session",
            "last_session",
        )
        read_only_fields = fields

    def get_stream_key_masked(self, stream: LiveStream) -> str:
        return encoding.masked_key(stream.key_hint)

    @extend_schema_field(IngestSerializer)
    def get_ingest(self, stream: LiveStream) -> dict[str, Any]:
        return ingest_dict(services.ingest_for(stream))

    def get_viewers(self, stream: LiveStream) -> int:
        return services.viewers(stream)

    @extend_schema_field(LiveSessionSerializer(allow_null=True))
    def get_current_session(self, stream: LiveStream) -> dict[str, Any] | None:
        session = services.active_session(stream)
        return dict(LiveSessionSerializer(session).data) if session else None

    @extend_schema_field(LiveSessionSerializer(allow_null=True))
    def get_last_session(self, stream: LiveStream) -> dict[str, Any] | None:
        session = (
            LiveSession.unscoped.select_related("video")
            .filter(stream=stream, status=LiveSession.Status.ENDED)
            .order_by("-started_at")
            .first()
        )
        return dict(LiveSessionSerializer(session).data) if session else None


class SaveStreamSerializer(serializers.Serializer):
    """Create (``title`` required) or update (only the fields sent)."""

    title = serializers.CharField(min_length=4, max_length=255)
    description = serializers.CharField(required=False, allow_blank=True, max_length=5000)
    scheduled_at = serializers.DateTimeField(
        required=False, allow_null=True, help_text="A future time makes the stream scheduled"
    )
    chat_mode = serializers.ChoiceField(choices=ChatMode.choices, required=False)
    slow_mode_seconds = serializers.IntegerField(
        required=False, min_value=0, max_value=MAX_SLOW_MODE
    )
    dvr_enabled = serializers.BooleanField(required=False)
    dvr_window = serializers.IntegerField(required=False, min_value=60, max_value=MAX_DVR_WINDOW)
    record = serializers.BooleanField(required=False)
    latency_mode = serializers.ChoiceField(choices=LatencyMode.choices, required=False)
    player = serializers.IntegerField(required=False, allow_null=True)
    domains = serializers.JSONField(
        required=False, help_text="Sites that may embed the stream: 'a.com, *.b.com' or a list"
    )
    ip_geo = serializers.JSONField(required=False)
    watermark = serializers.JSONField(required=False, help_text="Watermark layers")
    watermark_template_id = serializers.IntegerField(required=False, allow_null=True)

    def service_data(self) -> dict[str, Any]:
        data = dict(self.validated_data)
        if "title" in data:
            data["title"] = data["title"].strip()
        return data


class CreatedStreamSerializer(serializers.Serializer):
    stream = LiveStreamSerializer()
    stream_key = serializers.CharField(help_text="Shown once. Store it in your encoder.")
    ingest = IngestSerializer(help_text="With the real key, shown once")


class RotatedKeySerializer(serializers.Serializer):
    stream_key = serializers.CharField()
    ingest = IngestSerializer()


class LiveFeaturesSerializer(serializers.Serializer):
    latency = serializers.BooleanField()
    dvr = serializers.BooleanField()
    recording = serializers.BooleanField()
    chat = serializers.BooleanField()
    polls = serializers.BooleanField()


class PlanRefSerializer(serializers.Serializer):
    id = serializers.CharField()
    name = serializers.CharField()


class LiveAccessSerializer(serializers.Serializer):
    allowed = serializers.BooleanField()
    plan_id = serializers.CharField(allow_null=True)
    plan_name = serializers.CharField(allow_null=True)
    trial = serializers.BooleanField()
    expires_at = serializers.DateTimeField(allow_null=True)
    features = LiveFeaturesSerializer()
    concurrent_viewers = serializers.IntegerField(allow_null=True)
    required_plan = PlanRefSerializer(allow_null=True)


class StreamHealthSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=LiveStatus.choices)
    viewers = serializers.IntegerField()
    peak_viewers = serializers.IntegerField()
    session = LiveSessionSerializer(allow_null=True)
    samples = HealthSampleSerializer(many=True)


class ChatAuthorSerializer(serializers.Serializer):
    id = serializers.CharField(help_text="Opaque author id; mute by this")
    name = serializers.CharField()
    role = serializers.ChoiceField(choices=ChatMessage.Role.choices)
    user_id = serializers.CharField(allow_null=True, help_text="The OTP's userId, when known")


class ChatMessageSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    author = serializers.SerializerMethodField()
    text = serializers.CharField()
    created_at = serializers.DateTimeField()
    deleted = serializers.SerializerMethodField()

    @extend_schema_field(ChatAuthorSerializer)
    def get_author(self, message: ChatMessage) -> dict[str, Any]:
        return {
            "id": message.author_key,
            "name": message.author_name,
            "role": message.role,
            "user_id": message.author_user_id or None,
        }

    def get_deleted(self, message: ChatMessage) -> bool:
        return message.deleted_at is not None


class ChatPageSerializer(serializers.Serializer):
    results = ChatMessageSerializer(many=True)
    has_more = serializers.BooleanField()


class SendMessageSerializer(serializers.Serializer):
    text = serializers.CharField(max_length=ChatMessage.MAX_LENGTH * 2)


class MuteSerializer(serializers.ModelSerializer[ChatMute]):
    author_id = serializers.CharField(source="author_key")

    class Meta:
        model = ChatMute
        fields = ("author_id", "author_name", "until", "created_at")


class CreateMuteSerializer(serializers.Serializer):
    author_id = serializers.CharField(max_length=32)
    minutes = serializers.IntegerField(
        required=False, allow_null=True, min_value=1, max_value=chat.MAX_MUTE_MINUTES,
        help_text="Empty: until unmuted",
    )  # fmt: skip


class SlowModeSerializer(serializers.Serializer):
    seconds = serializers.IntegerField(min_value=0, max_value=MAX_SLOW_MODE)


class PollResultsSerializer(serializers.Serializer):
    counts = serializers.ListField(child=serializers.IntegerField())
    total = serializers.IntegerField()


class PollSerializer(serializers.ModelSerializer[Poll]):
    results = serializers.SerializerMethodField()

    class Meta:
        model = Poll
        fields = (
            "id",
            "kind",
            "question",
            "options",
            "correct_option",
            "status",
            "revealed",
            "opened_at",
            "closed_at",
            "created_at",
            "results",
        )

    @extend_schema_field(PollResultsSerializer)
    def get_results(self, poll: Poll) -> dict[str, Any]:
        counts = poll.counts()
        return {"counts": counts, "total": sum(counts)}


class SavePollSerializer(serializers.Serializer):
    kind = serializers.ChoiceField(choices=Poll.Kind.choices, required=False)
    question = serializers.CharField(max_length=200)
    options = serializers.ListField(
        child=serializers.CharField(max_length=chat.OPTION_MAX),
        min_length=Poll.MIN_OPTIONS,
        max_length=Poll.MAX_OPTIONS,
    )
    correct_option = serializers.IntegerField(
        required=False, allow_null=True, min_value=0, help_text="Quizzes: the right answer's index"
    )


class CountSerializer(serializers.Serializer):
    count = serializers.IntegerField()


# ============================================================================= public API


class ApiDvrSerializer(serializers.Serializer):
    enabled = serializers.BooleanField()
    windowSeconds = serializers.IntegerField(help_text="How far viewers can rewind, up to 14400")


class ApiRtmpSerializer(serializers.Serializer):
    server = serializers.CharField()
    streamKey = serializers.CharField(help_text="Masked except in the create and rotate answers")
    url = serializers.CharField()


class ApiIngestSerializer(serializers.Serializer):
    rtmp = ApiRtmpSerializer()
    srt = SrtIngestSerializer()


class ApiLiveSessionSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    status = serializers.ChoiceField(choices=LiveSession.Status.choices)
    startedAt = serializers.DateTimeField(source="started_at")
    endedAt = serializers.DateTimeField(source="ended_at", allow_null=True)
    endReason = serializers.CharField(source="end_reason")
    peakViewers = serializers.IntegerField(source="peak_viewers")
    recording = serializers.SerializerMethodField()

    @extend_schema_field(OpenApiTypes.OBJECT)
    def get_recording(self, session: LiveSession) -> dict[str, Any]:
        return {
            "enabled": session.record,
            "status": session.recording_status,
            "videoId": session.video.public_id if session.video_id and session.video else None,
        }


class ApiLiveStreamSerializer(serializers.Serializer):
    id = serializers.CharField(source="public_id", help_text="32-character stream id")
    title = serializers.CharField()
    description = serializers.CharField()
    status = serializers.ChoiceField(choices=LiveStatus.choices)
    scheduledAt = serializers.DateTimeField(source="scheduled_at", allow_null=True)
    chatMode = serializers.ChoiceField(source="chat_mode", choices=ChatMode.choices)
    dvr = serializers.SerializerMethodField()
    record = serializers.BooleanField()
    latencyMode = serializers.ChoiceField(source="latency_mode", choices=LatencyMode.choices)
    playerId = serializers.IntegerField(source="player_id", allow_null=True)
    whitelisthref = serializers.ListField(source="domains", child=serializers.CharField())
    ingest = serializers.SerializerMethodField()
    startedAt = serializers.DateTimeField(source="started_at", allow_null=True)
    endedAt = serializers.DateTimeField(source="ended_at", allow_null=True)
    createdAt = serializers.DateTimeField(source="created_at")
    session = serializers.SerializerMethodField()
    recordings = serializers.SerializerMethodField()

    @extend_schema_field(ApiDvrSerializer)
    def get_dvr(self, stream: LiveStream) -> dict[str, Any]:
        return {"enabled": stream.dvr_enabled, "windowSeconds": stream.dvr_window}

    @extend_schema_field(ApiIngestSerializer)
    def get_ingest(self, stream: LiveStream) -> dict[str, Any]:
        return services.ingest_for(stream).as_dict()

    @extend_schema_field(ApiLiveSessionSerializer(allow_null=True))
    def get_session(self, stream: LiveStream) -> dict[str, Any] | None:
        """The broadcast running now, else the latest one."""
        session = (
            LiveSession.unscoped.select_related("video")
            .filter(stream=stream)
            .order_by("-started_at")
            .first()
        )
        return dict(ApiLiveSessionSerializer(session).data) if session else None

    @extend_schema_field(ApiLiveSessionSerializer(many=True))
    def get_recordings(self, stream: LiveStream) -> list[dict[str, Any]]:
        """The last 10 broadcasts that were recorded."""
        rows = (
            LiveSession.unscoped.select_related("video")
            .filter(stream=stream, record=True)
            .order_by("-started_at")[:10]
        )
        return [dict(ApiLiveSessionSerializer(s).data) for s in rows]


class ApiCreatedLiveStreamSerializer(ApiLiveStreamSerializer):
    streamKey = serializers.CharField(help_text="Shown once")


class ApiSaveLiveStreamSerializer(serializers.Serializer):
    title = serializers.CharField(min_length=4, max_length=255)
    description = serializers.CharField(required=False, allow_blank=True, max_length=5000)
    scheduledAt = serializers.DateTimeField(required=False, allow_null=True)
    chatMode = serializers.ChoiceField(choices=ChatMode.choices, required=False)
    dvr = serializers.BooleanField(required=False, help_text="DVR (rewind while live)")
    dvrWindow = serializers.IntegerField(required=False, min_value=60, max_value=MAX_DVR_WINDOW)
    record = serializers.BooleanField(required=False, help_text="Record each broadcast to a VOD")
    latencyMode = serializers.ChoiceField(choices=LatencyMode.choices, required=False)
    player = serializers.IntegerField(required=False, allow_null=True, help_text="Player profile")
    whitelisthref = serializers.JSONField(
        required=False, help_text="Sites that may embed it: 'a.com, *.b.com' or a list"
    )
    ipGeo = serializers.JSONField(required=False)
    annotate = serializers.JSONField(required=False, help_text="Watermark layers")
    watermarkTemplateId = serializers.IntegerField(required=False, allow_null=True)

    FIELDS = {
        "title": "title",
        "description": "description",
        "scheduledAt": "scheduled_at",
        "chatMode": "chat_mode",
        "dvr": "dvr_enabled",
        "dvrWindow": "dvr_window",
        "record": "record",
        "latencyMode": "latency_mode",
        "player": "player",
        "whitelisthref": "domains",
        "ipGeo": "ip_geo",
        "annotate": "watermark",
        "watermarkTemplateId": "watermark_template_id",
    }

    def service_data(self) -> dict[str, Any]:
        return {self.FIELDS[k]: v for k, v in self.validated_data.items() if k in self.FIELDS}
