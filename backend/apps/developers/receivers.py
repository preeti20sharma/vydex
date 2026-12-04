"""Turn video lifecycle signals into webhook events, after the change is committed."""

from __future__ import annotations

from typing import Any

from django.db import transaction
from django.dispatch import Signal

from apps.videos import signals

from . import webhooks

VIDEO_EVENTS: list[tuple[Signal, str]] = [
    (signals.video_uploaded, "video:uploaded"),
    (signals.video_processing, "video:processing"),
    (signals.video_ready, "video:ready"),
    (signals.video_failed, "video:error"),
    (signals.video_updated, "video:updated"),
    (signals.video_deleted, "video:deleted"),
    (signals.poster_uploaded, "poster:uploaded"),
    (signals.caption_uploaded, "caption:uploaded"),
    (signals.caption_generated, "caption:generated"),
]


def _receiver(event: str) -> Any:
    def receive(sender: Any, video: Any, subtitle: Any = None, **kwargs: Any) -> None:
        org_id, pk = video.organization_id, video.pk
        # The row may be gone by the time the event is built (a purge); fall back to this.
        fallback = {"id": video.public_id, "title": video.title, "status": video.status}
        extra = None
        if subtitle is not None:
            extra = {
                "caption": {
                    "id": f"subtitle_{subtitle.pk}",
                    "language": subtitle.language,
                    "label": subtitle.label,
                    "source": subtitle.source,
                    "status": subtitle.status,
                }
            }
        transaction.on_commit(
            lambda: webhooks.emit_video(org_id, pk, event, extra=extra, fallback=fallback)
        )

    receive.__name__ = f"emit_{event.replace(':', '_')}"
    return receive


def connect() -> None:
    for signal, event in VIDEO_EVENTS:
        signal.connect(_receiver(event), weak=False, dispatch_uid=f"webhooks:{event}")
