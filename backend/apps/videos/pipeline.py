"""Pipeline runtime shared by the Celery tasks in ``workers.media`` and ``workers.packaging``.

Flow for one version of one video::

    probe ─┬─ transcode 240p ─┐
           ├─ transcode …    ─┤
           ├─ transcode audio ┼─ package (HLS AES-128 + DASH ClearKey) ── finalize
           └─ thumbnails     ─┘

``probe`` builds the rest once it knows the source's size (a chord: parallel encodes, then
packaging). Every task is idempotent and checks that its video still exists, is not in the trash
and is still on the same version; otherwise it stops quietly. A task that fails for good marks the
video ``failed`` with a message the dashboard can show.
"""

from __future__ import annotations

import subprocess
import tempfile
import time
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

import structlog
from django.conf import settings
from django.core.cache import cache
from django.db import transaction
from django.utils import timezone

from apps.core.realtime import notify_org
from workers.base import PermanentError

from . import signals
from .models import Video, VideoStatus

log = structlog.get_logger(__name__)

# Share of the overall progress bar each stage owns.
PROBE_END = 3
ENCODE_END = 80
PACKAGE_END = 97


class SourceError(PermanentError):
    """Raised for problems with the uploaded file itself; the message is shown to the customer."""

    code = "unsupported_source"


class ToolError(PermanentError):
    code = "processing_failed"


# ----------------------------------------------------------------------------- loading


def load(video_pk: int, version: int) -> Video | None:
    """The video, or None if it was deleted, trashed or re-uploaded since the task was queued."""
    video = Video.unscoped.select_related("organization").filter(pk=video_pk).first()
    if video is None or video.deleted_at is not None or video.version != version:
        log.info("pipeline.stale", video=video_pk, version=version)
        return None
    return video


# ----------------------------------------------------------------------------- start and state


def start(video: Video) -> None:
    """Queue processing of the video's current version (after an upload or import completes)."""
    from workers.media import probe

    Video.unscoped.filter(pk=video.pk).update(
        status=VideoStatus.QUEUED, progress=0, error_code="", error_message=""
    )
    video.status, video.progress = VideoStatus.QUEUED, 0
    publish(video)
    pk, version = video.pk, video.version
    transaction.on_commit(lambda: probe.delay(pk, version))


def publish(video: Video, **extra: Any) -> None:
    notify_org(
        video.organization_id,
        {
            "type": "video.progress",
            "videoId": video.public_id,
            "status": video.status,
            "progress": video.progress,
            **extra,
        },
    )


def set_status(video: Video, status: str, **fields: Any) -> None:
    fields["status"] = status
    Video.unscoped.filter(pk=video.pk, version=video.version).update(**fields)
    for name, value in fields.items():
        setattr(video, name, value)
    publish(video)


def mark_failed(video_pk: int, version: int, exc: BaseException) -> None:
    video = load(video_pk, version)
    if video is None or video.status in {VideoStatus.READY, VideoStatus.FAILED}:
        return
    if isinstance(exc, SourceError):
        code, message = exc.code, str(exc)
    elif isinstance(exc, ToolError):
        code = exc.code
        message = "Processing failed. Try again, or upload the file in another format."
    else:
        code = "processing_failed"
        message = "Processing failed. Try again; if it keeps failing, contact support."
    set_status(video, VideoStatus.FAILED, error_code=code, error_message=message[:500])
    log.warning("pipeline.failed", video=video_pk, version=version, code=code, error=str(exc))
    signals.video_failed.send(sender=Video, video=video)


# ----------------------------------------------------------------------------- progress


def _part_key(video_pk: int, version: int, part: str) -> str:
    return f"vs:progress:{video_pk}:{version}:{part}"


def _parts_key(video_pk: int, version: int) -> str:
    return f"vs:progress:{video_pk}:{version}:parts"


def register_parts(video: Video, parts: list[str]) -> None:
    cache.set(_parts_key(video.pk, video.version), parts, timeout=86_400)
    cache.delete_many([_part_key(video.pk, video.version, p) for p in parts])


class Reporter:
    """Turns per-part fractions into one overall percentage, saved and pushed at most once a second."""

    def __init__(self, video: Video, stage: str, part: str | None = None) -> None:
        self.video = video
        self.stage = stage
        self.part = part
        self._last = 0.0

    def __call__(self, fraction: float, force: bool = False) -> None:
        now = time.monotonic()
        if not force and now - self._last < 1.0:
            return
        self._last = now
        percent = self._overall(fraction)
        if percent <= self.video.progress and not force:
            return
        percent = max(percent, self.video.progress)
        Video.unscoped.filter(pk=self.video.pk, version=self.video.version).update(progress=percent)
        self.video.progress = percent
        publish(self.video)

    def _overall(self, fraction: float) -> int:
        v = self.video
        if self.stage == "probe":
            return int(PROBE_END * fraction)
        if self.stage == "package":
            return int(ENCODE_END + (PACKAGE_END - ENCODE_END) * fraction)
        # encode: average over the parts probe registered
        if self.part:
            cache.set(_part_key(v.pk, v.version, self.part), fraction, timeout=86_400)
        parts: list[str] = cache.get(_parts_key(v.pk, v.version)) or [self.part or ""]
        values = cache.get_many([_part_key(v.pk, v.version, p) for p in parts])
        done = sum(float(values.get(_part_key(v.pk, v.version, p), 0.0)) for p in parts)
        return int(PROBE_END + (ENCODE_END - PROBE_END) * done / max(1, len(parts)))


# ----------------------------------------------------------------------------- tools


@contextmanager
def workdir(prefix: str) -> Iterator[Path]:
    root = Path(settings.MEDIA_WORK_DIR)
    root.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=prefix, dir=root) as path:
        yield Path(path)


def run(
    cmd: list[str],
    *,
    duration: float = 0.0,
    on_progress: Callable[[float], None] | None = None,
    timeout: float | None = None,
) -> str:
    """Run FFmpeg, ffprobe or Packager. Returns stdout (unless progress is being parsed).

    A missing binary or a non-zero exit raises ``ToolError`` with the end of stderr in the log.
    """
    from .encoding import parse_progress

    log.debug("pipeline.run", cmd=cmd[0], args=len(cmd))
    with tempfile.TemporaryFile() as stderr:
        try:
            proc = subprocess.Popen(  # noqa: S603  (fixed binaries, argument list, no shell)
                cmd, stdout=subprocess.PIPE, stderr=stderr, text=True
            )
        except FileNotFoundError as exc:
            raise ToolError(f"{cmd[0]} is not installed on this worker") from exc
        output: list[str] = []
        if proc.stdout is None:  # pragma: no cover  (stdout=PIPE always sets it)
            raise ToolError("no output stream")
        started = time.monotonic()
        for line in proc.stdout:
            if on_progress is not None:
                fraction = parse_progress(line, duration)
                if fraction is not None:
                    on_progress(fraction)
            else:
                output.append(line)
            if timeout and time.monotonic() - started > timeout:
                proc.kill()
                raise ToolError(f"{Path(cmd[0]).name} timed out after {timeout:.0f}s")
        code = proc.wait()
        if code != 0:
            stderr.seek(0)
            tail = stderr.read()[-4000:].decode(errors="replace")
            log.warning("pipeline.tool_failed", tool=Path(cmd[0]).name, code=code, stderr=tail)
            raise ToolError(f"{Path(cmd[0]).name} exited with {code}: {tail[-500:]}")
        return "".join(output)


def now() -> Any:
    return timezone.now()
