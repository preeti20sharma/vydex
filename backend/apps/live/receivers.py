"""A recording's video finished (or failed) processing: update its broadcast and fire
``live:recording_ready``."""

from __future__ import annotations

from typing import Any

from django.db import transaction

from apps.videos import signals

from .models import LiveSession


def recording_ready(sender: Any, video: Any, **kwargs: Any) -> None:
    session = LiveSession.unscoped.select_related("stream").filter(video_id=video.pk).first()
    if session is None:
        return
    LiveSession.unscoped.filter(pk=session.pk).update(
        recording_status=LiveSession.Recording.READY, recording_error=""
    )
    org_id, stream_pk, session_pk, video_pk = (
        session.organization_id,
        session.stream_id,
        session.pk,
        video.pk,
    )

    def _send() -> None:
        from apps.developers import webhooks

        from . import services
        from .models import LiveStream

        event = "live:recording_ready"
        if not webhooks.subscribers(org_id, event):
            return
        stream = LiveStream.unscoped.filter(pk=stream_pk).first()
        if stream is None:
            return
        payload = services.stream_payload(stream)
        payload["sessionId"] = session_pk
        payload["video"] = webhooks.video_payload(video_pk)
        webhooks.emit(org_id, event, payload)

    transaction.on_commit(_send)


def recording_failed(sender: Any, video: Any, **kwargs: Any) -> None:
    LiveSession.unscoped.filter(video_id=video.pk).update(
        recording_status=LiveSession.Recording.FAILED,
        recording_error=(video.error_message or "The recording could not be processed.")[:300],
    )


def connect() -> None:
    signals.video_ready.connect(recording_ready, dispatch_uid="live.recording_ready")
    signals.video_failed.connect(recording_failed, dispatch_uid="live.recording_failed")
