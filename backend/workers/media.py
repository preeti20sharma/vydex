"""FFmpeg tasks on the ``media`` queue: probe, the H.264 ladder, audio, posters and seek sprites,
plus URL imports. See ``apps.videos.pipeline`` for the flow."""

from __future__ import annotations

import json
from collections.abc import Callable
from pathlib import Path

import structlog
from celery import chord, shared_task
from django.conf import settings
from django.utils import timezone

from apps.videos import encoding, signals, storage
from apps.videos.models import FileKind, MediaFile, Video, VideoStatus
from apps.videos.pipeline import (
    Reporter,
    SourceError,
    load,
    register_parts,
    run,
    set_status,
    workdir,
)
from workers.base import PipelineTask

log = structlog.get_logger(__name__)

POSTER_WIDTHS = (1280, 640, 320)


def _source_url(video: Video) -> str:
    return storage.presigned_get(storage.source_bucket(), video.source_key, seconds=12 * 3600)


def probe_of(video: Video) -> encoding.ProbeResult:
    """The stored probe, already rotated to display orientation."""
    return encoding.ProbeResult(
        duration=float(video.duration or 0),
        width=int(video.width or 0),
        height=int(video.height or 0),
        fps=float(video.fps or 30),
        video_codec=video.video_codec,
        audio_codec=video.audio_codec,
        has_audio=video.has_audio,
    )


def _target(video: Video, short_side: int) -> encoding.Target:
    for target in encoding.ladder_for(probe_of(video)):
        if target.rung.short_side == short_side:
            return target
    raise SourceError(f"No {short_side}p rendition for this source.")


def _scaled(report: Reporter, lo: float, hi: float) -> Callable[[float], None]:
    return lambda fraction: report(lo + (hi - lo) * fraction)


def work_key(video: Video, name: str) -> str:
    return f"{storage.work_prefix(video, video.version)}{name}.mp4"


# ----------------------------------------------------------------------------- probe


@shared_task(base=PipelineTask, name="workers.media.probe")
def probe(video_pk: int, version: int) -> None:
    video = load(video_pk, version)
    if video is None:
        return
    first_run = video.status != VideoStatus.PROCESSING
    set_status(video, VideoStatus.PROCESSING, processing_started_at=timezone.now(), progress=0)
    if first_run:  # a redelivered probe task does not announce it twice
        signals.video_processing.send(sender=Video, video=video)

    out = run(encoding.probe_command(settings.FFPROBE_BIN, _source_url(video)), timeout=600)
    try:
        data = json.loads(out)
        result = encoding.parse_probe(data)
    except encoding.UnsupportedSource as exc:
        raise SourceError(f"{exc} Upload a video file such as MP4, MOV, MKV or WebM.") from exc
    except (ValueError, KeyError, TypeError) as exc:
        raise SourceError("We could not read this file. Upload a video file such as MP4.") from exc

    width, height = result.display_size
    Video.unscoped.filter(pk=video.pk, version=version).update(
        duration=result.duration,
        width=width,
        height=height,
        fps=result.fps,
        video_codec=result.video_codec,
        audio_codec=result.audio_codec,
        has_audio=result.has_audio,
        probe={"format": data.get("format", {}), "streams": data.get("streams", [])[:8]},
    )
    video.refresh_from_db()

    targets = encoding.ladder_for(probe_of(video))
    parts = [t.rung.name for t in targets] + (["audio"] if result.has_audio else []) + ["thumbs"]
    register_parts(video, parts)
    Reporter(video, "probe")(1.0, force=True)

    from workers.packaging import finalize, package

    header = [transcode_rendition.si(video.pk, version, t.rung.short_side) for t in targets]
    if result.has_audio:
        header.append(transcode_audio.si(video.pk, version))
    header.append(thumbnails.si(video.pk, version))
    workflow = chord(header, package.si(video.pk, version)) | finalize.si(video.pk, version)
    workflow.apply_async()
    log.info(
        "pipeline.probed", video=video.pk, version=version, ladder=[t.rung.name for t in targets]
    )


# ----------------------------------------------------------------------------- encodes


@shared_task(base=PipelineTask, name="workers.media.transcode_rendition")
def transcode_rendition(video_pk: int, version: int, short_side: int) -> None:
    video = load(video_pk, version)
    if video is None:
        return
    target = _target(video, short_side)
    report = Reporter(video, "encode", target.rung.name)
    key = work_key(video, target.rung.name)
    if storage.head(storage.media_bucket(), key):
        report(1.0, force=True)
        return
    with workdir("encode-") as d:
        out = d / "video.mp4"
        commands = encoding.transcode_commands(
            settings.FFMPEG_BIN,
            _source_url(video),
            target,
            str(out),
            str(d / "pass"),
            mode=settings.TRANSCODE_MODE,
        )
        # Two-pass: the first pass is roughly 40% of the work.
        spans = [(0.0, 1.0)] if len(commands) == 1 else [(0.0, 0.4), (0.4, 1.0)]
        for cmd, (lo, hi) in zip(commands, spans, strict=True):
            run(
                cmd,
                duration=float(video.duration or 0),
                on_progress=_scaled(report, lo, hi),
                timeout=settings.TRANSCODE_TIMEOUT,
            )
        storage.upload_file(out, storage.media_bucket(), key, "video/mp4")
    report(1.0, force=True)


@shared_task(base=PipelineTask, name="workers.media.transcode_audio")
def transcode_audio(video_pk: int, version: int) -> None:
    video = load(video_pk, version)
    if video is None:
        return
    report = Reporter(video, "encode", "audio")
    key = work_key(video, "audio")
    if storage.head(storage.media_bucket(), key):
        report(1.0, force=True)
        return
    with workdir("audio-") as d:
        out = d / "audio.mp4"
        run(
            encoding.audio_command(settings.FFMPEG_BIN, _source_url(video), str(out)),
            duration=float(video.duration or 0),
            on_progress=report,
            timeout=settings.TRANSCODE_TIMEOUT,
        )
        storage.upload_file(out, storage.media_bucket(), key, "audio/mp4")
    report(1.0, force=True)


# ----------------------------------------------------------------------------- posters and sprites


def _image_size(path: Path) -> tuple[int, int]:
    from PIL import Image

    with Image.open(path) as img:
        return img.size


def _save_file(
    video: Video, kind: str, key: str, path: Path, content_type: str, custom: bool = False
) -> MediaFile:
    size = storage.upload_file(path, storage.media_bucket(), key, content_type)
    width = height = None
    if content_type.startswith("image/"):
        width, height = _image_size(path)
    media, _ = MediaFile.unscoped.update_or_create(
        bucket=storage.media_bucket(),
        key=key,
        defaults={
            "organization_id": video.organization_id,
            "video": video,
            "version": video.version,
            "kind": kind,
            "size_bytes": size,
            "content_type": content_type,
            "width": width,
            "height": height,
            "custom": custom,
        },
    )
    return media


def make_posters(video: Video, source: str, at: float, name: str, custom: bool) -> MediaFile:
    """Grab one frame at ``at`` seconds in each poster width; returns the largest."""
    prefix = f"{storage.video_prefix(video)}posters/"
    widths = [w for w in POSTER_WIDTHS if w <= (video.width or POSTER_WIDTHS[-1])] or [
        int(video.width or POSTER_WIDTHS[-1])
    ]
    largest: MediaFile | None = None
    with workdir("poster-") as d:
        for width in widths:
            out = d / f"{name}_{width}.jpg"
            run(encoding.poster_command(settings.FFMPEG_BIN, source, at, width, str(out)))
            media = _save_file(
                video, FileKind.POSTER, f"{prefix}{out.name}", out, "image/jpeg", custom
            )
            if largest is None or (media.width or 0) > (largest.width or 0):
                largest = media
    assert largest is not None  # noqa: S101  (widths is never empty)
    return largest


@shared_task(base=PipelineTask, name="workers.media.thumbnails")
def thumbnails(video_pk: int, version: int) -> None:
    video = load(video_pk, version)
    if video is None:
        return
    report = Reporter(video, "encode", "thumbs")
    duration = float(video.duration or 0)
    source = _source_url(video)

    poster = make_posters(video, source, duration * 0.1, "poster", custom=False)
    current = video.poster
    if current is None or not current.custom:
        Video.unscoped.filter(pk=video.pk).update(poster=poster)
    report(0.3, force=True)

    plan = encoding.sprite_plan(duration, int(video.width or 16), int(video.height or 9))
    prefix = f"{storage.video_prefix(video)}sprites/"
    with workdir("sprite-") as d:
        run(
            encoding.sprite_command(settings.FFMPEG_BIN, source, plan, str(d / "sprite_%03d.jpg")),
            timeout=settings.TRANSCODE_TIMEOUT,
        )
        sheets = sorted(p for p in d.glob("sprite_*.jpg"))
        for sheet in sheets:
            _save_file(video, FileKind.SPRITE, f"{prefix}{sheet.name}", sheet, "image/jpeg")
        vtt = d / "sprites.vtt"
        vtt.write_text(encoding.sprite_vtt(plan, duration, [s.name for s in sheets]))
        _save_file(video, FileKind.SPRITE_VTT, f"{prefix}sprites.vtt", vtt, "text/vtt")
    report(1.0, force=True)


@shared_task(base=PipelineTask, name="workers.media.poster_from_frame")
def poster_from_frame(video_pk: int, version: int, at: float) -> None:
    """Custom poster picked from a frame in the dashboard."""
    from apps.videos import services

    video = load(video_pk, version)
    if video is None:
        return
    at = max(0.0, min(at, float(video.duration or 0) - 0.05))
    poster = make_posters(video, _source_url(video), at, f"frame_{int(at * 1000)}", custom=True)
    services.set_poster(video, poster)


# ----------------------------------------------------------------------------- URL import


@shared_task(base=PipelineTask, name="workers.media.fetch_url")
def fetch_url(video_pk: int, version: int) -> None:
    """Stream a public URL into the source bucket, then process it like an upload."""
    from apps.videos import imports, services

    video = load(video_pk, version)
    if video is None or video.status != VideoStatus.UPLOADING:
        return
    size = imports.fetch_into_source(video)
    services.mark_uploaded(video, size=size)
