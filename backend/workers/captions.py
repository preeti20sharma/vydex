"""Automatic captions on the ``captions`` queue, with faster-whisper (open source, runs here).

Install the extra on the caption workers only: ``pip install ".[captions]"``, then set
``CAPTIONS_ENABLED=true``. The model (``WHISPER_MODEL``, default ``small``) downloads on first use.
The audio is extracted with FFmpeg to 16 kHz mono first, so the model never reads the video.
"""

from __future__ import annotations

from typing import Any

import structlog
from celery import shared_task
from django.conf import settings

from apps.videos import signals, storage
from apps.videos.captions import CaptionError, Cue, validate
from apps.videos.models import Subtitle, Video
from apps.videos.pipeline import run, workdir

log = structlog.get_logger(__name__)


def _model() -> Any:
    from faster_whisper import WhisperModel  # optional dependency

    compute = "int8" if settings.WHISPER_DEVICE == "cpu" else "float16"
    return WhisperModel(
        settings.WHISPER_MODEL, device=settings.WHISPER_DEVICE, compute_type=compute
    )


def _fail(subtitle_pk: int, message: str) -> None:
    Subtitle.unscoped.filter(pk=subtitle_pk).update(
        status=Subtitle.Status.FAILED, error_message=message[:300]
    )


@shared_task(name="workers.captions.transcribe", acks_late=True, max_retries=0)
def transcribe(subtitle_pk: int, language: str = "auto") -> None:
    subtitle = Subtitle.unscoped.select_related("video").filter(pk=subtitle_pk).first()
    if subtitle is None or subtitle.status != Subtitle.Status.PROCESSING:
        return
    video = subtitle.video
    if video.deleted_at is not None or not video.source_key:
        _fail(subtitle_pk, "The video's original file is gone.")
        return
    try:
        model = _model()
    except ImportError:
        _fail(subtitle_pk, "Automatic captions are not installed on this server.")
        return

    source = storage.presigned_get(storage.source_bucket(), video.source_key, seconds=6 * 3600)
    try:
        with workdir("captions-") as d:
            audio = d / "audio.wav"
            run(
                [
                    settings.FFMPEG_BIN,
                    "-nostdin",
                    "-y",
                    "-i",
                    source,
                    "-vn",
                    "-ac",
                    "1",
                    "-ar",
                    "16000",
                    "-f",
                    "wav",
                    str(audio),
                ],
                timeout=settings.TRANSCODE_TIMEOUT,
            )
            segments, info = model.transcribe(
                str(audio), language=None if language == "auto" else language, vad_filter=True
            )
            cues: list[Cue] = [
                {"start": float(s.start), "end": float(s.end), "text": s.text.strip()}
                for s in segments
                if s.text.strip() and s.end > s.start
            ]
            detected = str(getattr(info, "language", "") or language)
    except Exception as exc:
        log.warning("captions.failed", subtitle=subtitle_pk, error=str(exc))
        _fail(subtitle_pk, "Captions could not be generated from this video's audio.")
        return

    try:
        clean = validate(cues, duration=video.duration, max_cues=Subtitle.MAX_CUES)
    except CaptionError as exc:
        _fail(subtitle_pk, str(exc))
        return
    if not clean:
        _fail(subtitle_pk, "No speech was found in this video.")
        return

    final_language = detected if language == "auto" else language
    taken = (
        Subtitle.unscoped.filter(video=video, language__iexact=final_language)
        .exclude(pk=subtitle_pk)
        .exists()
    )
    Subtitle.unscoped.filter(pk=subtitle_pk).update(
        cues=clean,
        status=Subtitle.Status.READY,
        error_message="",
        language=subtitle.language if taken else final_language,
    )
    from apps.playback.caching import invalidate_video

    invalidate_video(subtitle.video_id)  # update() sends no signals
    log.info("captions.ready", subtitle=subtitle_pk, cues=len(clean), language=final_language)
    subtitle.refresh_from_db()
    signals.caption_generated.send(sender=Video, video=video, subtitle=subtitle)
