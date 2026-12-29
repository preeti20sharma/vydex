"""Automatic captions on the ``captions`` queue.

Speech recognition is not implemented yet, so ``CAPTIONS_ENABLED`` stays off and nothing queues this
task. If it is switched on early, the track fails with a clear message instead of hanging.
"""

from __future__ import annotations

from celery import shared_task

from workers.base import BaseTask


@shared_task(base=BaseTask, name="workers.captions.transcribe")
def transcribe(subtitle_pk: int, language: str) -> None:
    from apps.videos.models import Subtitle

    Subtitle.unscoped.filter(pk=subtitle_pk).update(
        status=Subtitle.Status.FAILED,
        error_message="Automatic captions are not available yet. Upload a caption file instead.",
    )
