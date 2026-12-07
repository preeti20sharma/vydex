"""Live streaming: the transcoder MediaMTX runs for each broadcast, and the Celery tasks around it.

Where the transcoder runs
-------------------------
Inside the MediaMTX container (``infra/docker-compose.yml`` service ``mediamtx``, image target
``live`` in ``backend/Dockerfile``: the media worker image plus the MediaMTX binary). When an
encoder starts publishing ``live/{stream id}``, MediaMTX runs ``runOnReady``::

    python -m workers.live run

with ``MTX_PATH``, ``MTX_SOURCE_ID`` and ``MTX_SOURCE_TYPE`` in its environment. The process:

1. probes the stream from MediaMTX's local RTSP output (``LIVE_TRANSCODER_INPUT``);
2. calls ``POST {LIVE_HOOK_URL}/ready`` with the probe; the answer is the job: session, content
   key, ladder, segment length, playlist window and the S3 prefix ``live/{stream}/{session}/``;
3. runs one FFmpeg process (``apps.live.encoding.transcode_command``): an ABR ladder of
   1080/720/480/360 (never above the source), fMP4 HLS;
4. uploads what FFmpeg writes as it goes (``Uploader``): segments and init segments first, then
   each media playlist, then the master playlist once every rendition has one. Media segments
   are encrypted on the way (AES-128 with the session's key; FFmpeg can't encrypt fMP4 HLS) and
   the playlists get the key tag (``apps.live.encoding.add_segment_key``);
5. reports FFmpeg's fps and speed to ``POST {LIVE_HOOK_URL}/stats`` every 5 seconds (health);
6. when the input ends or MediaMTX stops it (SIGINT/SIGTERM), lets FFmpeg finish, uploads the
   rest and writes ``hls/_done_{run}``, which the recording task waits for.

If it crashes, MediaMTX restarts it (``runOnReadyRestart``); the ready hook resumes the same
session with a new ``run`` whose segment numbers never collide with the previous run's.
``runOnNotReady`` (``infra/mediamtx/hook.sh not-ready``, or ``python -m workers.live not-ready``)
ends the broadcast. On Windows, where MediaMTX can only kill its commands, the transcoder runs under
``python -m workers.live runner`` instead (see "runner" below).

Celery tasks
------------
``record_session``   (media queue)    the broadcast's segments -> one MP4 -> a new video in the
                                      "Live recordings" folder -> the normal VOD pipeline
``poll_health``      (default, Beat)  MediaMTX ``/v3/paths/list`` -> health samples -> dashboards
``cleanup_sessions`` (default, Beat)  delete live segments older than the retention period
``delete_live_prefix`` (default)      a deleted stream's segments
"""

from __future__ import annotations

import contextlib
import os
import re
import signal
import subprocess
import sys
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, timedelta
from pathlib import Path
from typing import Any

import structlog
from celery import shared_task
from django.conf import settings
from django.utils import timezone

from workers.base import BaseTask

log = structlog.get_logger(__name__)

RECORDING_FOLDER = "Live recordings"
RECORDING_RETRY_SECONDS = 15
STATS_SECONDS = 5.0
SCAN_SECONDS = 0.5
STOP_GRACE_SECONDS = 15.0
MAX_PART_BYTES = 256 * 1024 * 1024
_LIVE_PREFIX = re.compile(r"^live/\d+/(\d+/)?$")


# ============================================================================= uploader


@dataclass(frozen=True)
class SegmentKey:
    """The session's AES-128 content key: the playlists name ``uri``; segments use ``iv``."""

    key: bytes
    iv: str
    uri: str


class Uploader:
    """Mirror FFmpeg's output folder to S3 in an order players can rely on.

    A media playlist is uploaded only after every file it references, and the master playlist
    only once every rendition has a playlist, so a player never fetches a file that isn't there
    yet. Segments and init segments are immutable and uploaded once; playlists are re-uploaded
    whenever they change. FFmpeg writes with ``temp_file``, so a file it references is complete.
    With a ``key``, media segments are encrypted before upload and the playlists declare it.
    """

    def __init__(
        self,
        root: Path,
        prefix: str,
        renditions: list[str],
        master: str,
        put: Callable[[Path | bytes, str, str], None],
        key: SegmentKey | None = None,
    ) -> None:
        self.root = root
        self.prefix = prefix
        self.renditions = renditions
        self.master = master
        self.put = put
        self.key = key
        self.uploaded: set[str] = set()
        self.playlists: dict[str, str] = {}
        self.master_done = False

    def scan(self) -> int:
        """Upload whatever is new. Returns the number of objects written."""
        from apps.live.encoding import (
            add_segment_key,
            encrypt_segment,
            is_init_segment,
            playlist_references,
            safe_name,
        )
        from apps.videos.storage import content_type_for

        written = 0
        for name in self.renditions:
            folder = self.root / "hls" / name
            playlist = folder / "index.m3u8"
            try:
                text = playlist.read_text(encoding="utf-8")
            except (FileNotFoundError, UnicodeDecodeError):
                continue
            if text == self.playlists.get(name):
                continue
            refs = playlist_references(text)
            missing = False
            for ref in refs:
                if not safe_name(ref):
                    continue
                rel = f"hls/{name}/{ref}"
                if rel in self.uploaded:
                    continue
                path = folder / ref
                if not path.is_file():
                    missing = True  # deleted already (window slid past it); skip
                    continue
                body: Path | bytes = path
                if self.key is not None and not is_init_segment(ref):
                    body = encrypt_segment(path.read_bytes(), self.key.key, self.key.iv)
                self.put(body, self.prefix + rel, content_type_for(ref))
                self.uploaded.add(rel)
                written += 1
            if missing:
                log.debug("live.upload_missing_ref", rendition=name)
            published = text
            if self.key is not None:
                published = add_segment_key(text, self.key.uri, self.key.iv)
            self.put(
                published.encode(),
                f"{self.prefix}hls/{name}/index.m3u8",
                content_type_for("index.m3u8"),
            )
            self.playlists[name] = text
            written += 1
        if not self.master_done and all(n in self.playlists for n in self.renditions):
            self.put(
                self.master.encode(),
                f"{self.prefix}hls/master.m3u8",
                content_type_for("index.m3u8"),
            )
            self.master_done = True
            written += 1
        return written

    def finish(self, run: int) -> None:
        """Final upload, then the done marker for this run."""
        from apps.live.encoding import done_marker

        self.scan()
        self.put(b"done\n", self.prefix + done_marker(run), "text/plain")


def s3_put(bucket: str) -> Callable[[Path | bytes, str, str], None]:
    from apps.videos import storage

    def put(body: Path | bytes, key: str, content_type: str) -> None:
        if isinstance(body, Path):
            storage.upload_file(body, bucket, key, content_type)
        else:
            storage.upload_bytes(body, bucket, key, content_type)

    return put


# ============================================================================= transcoder


class HookFailed(Exception):
    def __init__(self, status: int, code: str = "") -> None:
        super().__init__(f"hook answered {status} {code}".strip())
        self.status = status
        self.code = code


def call_hook(name: str, body: dict[str, Any], timeout: float = 10.0) -> dict[str, Any]:
    import requests

    response = requests.post(
        f"{str(settings.LIVE_HOOK_URL).rstrip('/')}/{name}",
        json=body,
        headers={"X-Live-Hook-Secret": str(settings.LIVE_HOOK_SECRET)},
        timeout=timeout,
    )
    try:
        data = response.json()
    except ValueError:
        data = {}
    if response.status_code != 200:
        raise HookFailed(response.status_code, str(data.get("code") or ""))
    return data if isinstance(data, dict) else {}


def probe_source(source: str) -> dict[str, Any]:
    """Width, height, fps, codecs and keyframe interval of what the encoder sends."""
    import json

    from apps.live import encoding
    from apps.videos.pipeline import run

    video = json.loads(
        run(encoding.probe_command(settings.FFPROBE_BIN, source), timeout=30) or "{}"
    )
    try:
        audio = json.loads(
            run(encoding.audio_probe_command(settings.FFPROBE_BIN, source), timeout=20) or "{}"
        )
    except Exception:
        audio = {}
    return encoding.parse_probe(video, audio).as_dict()


class Progress:
    """Latest ``fps`` and ``speed`` from FFmpeg's ``-progress pipe:1`` output."""

    def __init__(self) -> None:
        self.values: dict[str, float] = {}

    def feed(self, line: str) -> None:
        key, _, value = line.strip().partition("=")
        if key in ("fps", "speed"):
            with contextlib.suppress(ValueError):
                self.values[key] = float(value.rstrip("x").strip())

    def read(self, stream: Any) -> None:
        for line in stream:
            self.feed(line if isinstance(line, str) else line.decode(errors="replace"))


class Transcoder:
    """One run: FFmpeg plus the upload loop, until the input ends or a stop is requested."""

    def __init__(self, job: dict[str, Any], source: str, workdir: Path, path: str) -> None:
        from apps.live import encoding

        self.job = job
        self.source = source
        self.workdir = workdir
        self.path = path
        self.run = int(job["run"])
        self.stop_requested = threading.Event()
        self.progress = Progress()
        self.renditions = [
            encoding.LiveRendition(
                name=r["name"],
                width=int(r["width"]),
                height=int(r["height"]),
                bitrate=int(r["bitrate"]),
                maxrate=int(r["maxrate"]),
            )
            for r in job["renditions"]
        ]
        self.uploader = Uploader(
            workdir,
            job["output"]["prefix"],
            [r.name for r in self.renditions],
            encoding.master_playlist(self.renditions, bool(job.get("hasAudio", True))),
            s3_put(job["output"]["bucket"]),
            SegmentKey(bytes.fromhex(job["key"]["key"]), job["key"]["iv"], job["key"]["uri"]),
        )

    def command(self) -> list[str]:
        from apps.live import encoding

        for r in self.renditions:
            (self.workdir / "hls" / r.name).mkdir(parents=True, exist_ok=True)
        return encoding.transcode_command(
            settings.FFMPEG_BIN,
            self.source,
            str(self.workdir),
            self.renditions,
            has_audio=bool(self.job.get("hasAudio", True)),
            seconds=int(self.job["segmentSeconds"]),
            list_size=int(self.job["playlistSize"]),
            run=self.run,
            low_latency=bool(self.job.get("lowLatency")),
        )

    def stop(self, *_: Any) -> None:
        self.stop_requested.set()

    def execute(self, popen: Callable[..., Any] = subprocess.Popen) -> int:
        """Run FFmpeg to the end. Returns its exit code (0 after a requested stop)."""
        proc = popen(
            self.command(),
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=None,
            text=True,
        )
        reader = threading.Thread(target=self.progress.read, args=(proc.stdout,), daemon=True)
        reader.start()
        last_stats = 0.0
        code: int | None = None
        try:
            while True:
                code = proc.poll()
                self._scan()
                if code is not None:
                    break
                if self.stop_requested.is_set():
                    code = self._finish_ffmpeg(proc)
                    break
                now = time.monotonic()
                if now - last_stats >= STATS_SECONDS:
                    last_stats = now
                    self._report()
                self.stop_requested.wait(SCAN_SECONDS)
        finally:
            if proc.poll() is None:
                proc.kill()
        self.uploader.finish(self.run)
        log.info("live.transcoder_done", path=self.path, run=self.run, code=code)
        return 0 if self.stop_requested.is_set() else int(code or 0)

    def _finish_ffmpeg(self, proc: Any) -> int:
        """Ask FFmpeg to end cleanly (``q``), so the last segments and playlists are written."""
        try:
            if proc.stdin is not None:
                proc.stdin.write("q")
                proc.stdin.flush()
        except (BrokenPipeError, OSError, ValueError):
            pass
        try:
            return int(proc.wait(timeout=STOP_GRACE_SECONDS))
        except subprocess.TimeoutExpired:
            proc.terminate()
            return int(proc.wait(timeout=5))

    def _scan(self) -> None:
        try:
            self.uploader.scan()
        except Exception as exc:
            log.warning("live.upload_failed", path=self.path, error=str(exc))

    def _report(self) -> None:
        if not self.progress.values:
            return
        try:
            call_hook("stats", {"path": self.path, **self.progress.values}, timeout=3)
        except Exception as exc:
            log.debug("live.stats_failed", error=str(exc))


def transcode(env: dict[str, str] | None = None) -> int:
    """``python -m workers.live run``: the whole runOnReady lifecycle. Returns the exit code."""
    from apps.videos.pipeline import workdir

    env = dict(os.environ if env is None else env)
    path = env.get("MTX_PATH", "")
    if not path:
        print("MTX_PATH is not set; run this from MediaMTX runOnReady.", file=sys.stderr)
        return 2
    runner = str(getattr(settings, "LIVE_RUNNER_ADDRESS", "") or "")
    if runner and env.get(RUNNER_CHILD_ENV) != "1":
        code = run_via_runner(runner, env)
        if code is not None:
            return code
        log.warning("live.runner_unreachable", runner=runner, path=path)
    source = f"{str(settings.LIVE_TRANSCODER_INPUT).rstrip('/')}/{path}"
    try:
        info = probe_source(source)
    except Exception as exc:
        log.warning("live.probe_failed", path=path, error=str(exc))
        info = None
    try:
        job = call_hook(
            "ready",
            {
                "path": path,
                "sourceId": env.get("MTX_SOURCE_ID", ""),
                "sourceType": env.get("MTX_SOURCE_TYPE", ""),
                "source": info,
            },
        )
    except HookFailed as exc:
        log.warning("live.ready_refused", path=path, status=exc.status, code=exc.code)
        time.sleep(5)  # MediaMTX restarts us; don't spin
        return 1
    with workdir("live-") as folder:
        transcoder = Transcoder(job, source, folder, path)
        signal.signal(signal.SIGTERM, transcoder.stop)
        signal.signal(signal.SIGINT, transcoder.stop)
        if hasattr(signal, "SIGBREAK"):  # Windows: Ctrl+Break in the console
            signal.signal(signal.SIGBREAK, transcoder.stop)
        if env.get(RUNNER_CHILD_ENV) == "1":
            stop_on_eof(sys.stdin, transcoder.stop)
        return transcoder.execute()


def not_ready(env: dict[str, str] | None = None) -> int:
    """``python -m workers.live not-ready``: MediaMTX ``runOnNotReady`` without a shell or curl
    (the native Windows stack; Docker uses ``infra/mediamtx/hook.sh``)."""
    env = dict(os.environ if env is None else env)
    path = env.get("MTX_PATH", "")
    if not path:
        print("MTX_PATH is not set; run this from MediaMTX runOnNotReady.", file=sys.stderr)
        return 2
    body = {"path": path, "sourceId": env.get("MTX_SOURCE_ID", "")}
    for attempt in range(3):
        try:
            call_hook("not-ready", body)
            return 0
        except Exception as exc:
            log.warning("live.not_ready_failed", path=path, attempt=attempt + 1, error=str(exc))
            time.sleep(1 + attempt)
    return 1


# ============================================================================= runner (Windows)
#
# On Windows, MediaMTX puts each runOnReady command in a job object and, when the encoder leaves,
# closes the job, which kills the transcoder and its FFmpeg at once: no signal, so no last upload
# and no ``_done`` marker. With ``LIVE_RUNNER_ADDRESS`` set, ``workers.live run`` only asks the
# runner (``python -m workers.live runner``, started outside MediaMTX) to start the real
# transcoder, then waits for it. When MediaMTX kills the waiting process, its connection drops,
# and the runner closes the transcoder's stdin, which stops it the same way SIGTERM does on Linux.
# The waiting process exits with the transcoder's code, so runOnReadyRestart works as before.

RUNNER_CHILD_ENV = "VS_LIVE_RUNNER_CHILD"
_RUNNER_ENV = re.compile(r"^(MTX_[A-Z_]+|RTSP_PORT)$")


def stop_on_eof(stream: Any, stop: Callable[[], None]) -> threading.Thread:
    """Call ``stop`` when ``stream`` (the runner's pipe) reaches its end."""

    def wait() -> None:
        with contextlib.suppress(Exception):
            while stream.read(1024):
                pass
        stop()

    thread = threading.Thread(target=wait, name="runner-stdin", daemon=True)
    thread.start()
    return thread


def _address(value: str) -> tuple[str, int]:
    host, _, port = value.rpartition(":")
    return host or "127.0.0.1", int(port)


def run_via_runner(address: str, env: dict[str, str]) -> int | None:
    """Have the runner start the transcoder and wait for its exit code. None when the runner
    can't be reached (the caller then transcodes in this process)."""
    import json
    import socket

    request = {
        "secret": str(settings.LIVE_HOOK_SECRET),
        "env": {k: v for k, v in env.items() if _RUNNER_ENV.match(k)},
    }
    try:
        conn = socket.create_connection(_address(address), timeout=3)
    except OSError:
        return None
    with conn:
        conn.settimeout(None)
        conn.sendall(json.dumps(request).encode() + b"\n")
        reply = conn.makefile("rb").readline()
    try:
        return int(json.loads(reply or b"{}").get("exit", 1))
    except (ValueError, TypeError, AttributeError):
        return 1


def serve_runner(address: str, popen: Callable[..., Any] = subprocess.Popen) -> None:
    """``python -m workers.live runner``: start a transcoder for each request, until killed."""
    import hmac
    import json
    import socketserver

    secret = str(settings.LIVE_HOOK_SECRET).encode()

    class Handler(socketserver.StreamRequestHandler):
        def handle(self) -> None:
            try:
                request = json.loads(self.rfile.readline(65536) or b"{}")
                given = str(request.get("secret") or "").encode()
                extra = {
                    str(k): str(v)
                    for k, v in (request.get("env") or {}).items()
                    if _RUNNER_ENV.match(str(k))
                }
            except (ValueError, AttributeError):
                return
            if not secret or not hmac.compare_digest(secret, given) or not extra.get("MTX_PATH"):
                self.wfile.write(b'{"exit": 2}\n')
                return
            code = run_child(extra, self.connection, popen)
            with contextlib.suppress(OSError):
                self.wfile.write(json.dumps({"exit": code}).encode() + b"\n")

    class Server(socketserver.ThreadingTCPServer):
        daemon_threads = True
        allow_reuse_address = False

    with Server(_address(address), Handler) as server:
        log.info("live.runner_listening", address=address)
        server.serve_forever()


def run_child(extra: dict[str, str], conn: Any, popen: Callable[..., Any]) -> int:
    """One transcoder for one waiting runOnReady process; stop it when that process goes."""
    env = {**os.environ, **extra, RUNNER_CHILD_ENV: "1"}
    child = popen(
        [sys.executable, "-m", "workers.live", "run"],
        stdin=subprocess.PIPE,
        env=env,
        cwd=str(settings.BASE_DIR),
    )
    log.info("live.runner_started", path=extra.get("MTX_PATH"), pid=child.pid)

    def watch() -> None:
        # recv() returns b"" (or fails) once the waiting process exits or is killed.
        with contextlib.suppress(OSError):
            while conn.recv(1024):
                pass
        if child.poll() is None:
            log.info("live.runner_stopping", path=extra.get("MTX_PATH"), pid=child.pid)
            with contextlib.suppress(OSError, ValueError):
                child.stdin.close()

    threading.Thread(target=watch, name="runner-conn", daemon=True).start()
    try:
        code = int(child.wait(timeout=None))
    finally:
        if child.poll() is None:
            child.kill()
    log.info("live.runner_exited", path=extra.get("MTX_PATH"), code=code)
    return code


def main(argv: list[str]) -> int:
    import django

    os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings.prod")
    django.setup()
    command = argv[1:2]
    if command == ["run"]:
        return transcode()
    if command == ["not-ready"]:
        return not_ready()
    if command == ["runner"]:
        serve_runner(argv[2] if len(argv) > 2 else str(settings.LIVE_RUNNER_ADDRESS))
        return 0
    print("usage: python -m workers.live run | not-ready | runner [host:port]", file=sys.stderr)
    return 2


# ============================================================================= recording


def _fail_recording(session_pk: int, message: str) -> None:
    from apps.live.models import LiveSession

    LiveSession.unscoped.filter(pk=session_pk).update(
        recording_status=LiveSession.Recording.FAILED, recording_error=message[:300]
    )
    log.warning("live.recording_failed", session=session_pk, error=message)


def _object(bucket: str, key: str) -> bytes:
    from apps.videos import storage

    data = storage.read_bytes(bucket, key, max_bytes=MAX_PART_BYTES)
    if data is None:
        raise FileNotFoundError(key)
    return data


def _clear(data: bytes, key: bytes, iv: str) -> bytes:
    from apps.live import encoding

    return encoding.decrypt_segment(data, key, iv) if encoding.is_encrypted_part(data) else data


def build_recording(session: Any, key: bytes, iv: str, work: Path) -> Path | None:
    """Decrypt the top rendition's segments, one fMP4 file per transcoder run, and remux them
    into ``recording.mp4``. Returns None when the broadcast left no media."""
    from apps.live import encoding
    from apps.videos import storage
    from apps.videos.pipeline import run

    bucket = storage.media_bucket()
    if not session.ladder:
        return None
    top = session.ladder[0]["name"]
    folder = f"{session.prefix}hls/{top}/"
    names = [o["Key"][len(folder) :] for o in storage.iter_objects(bucket, folder)]
    groups = encoding.recording_parts([n for n in names if "/" not in n])
    if not groups:
        return None
    parts: list[str] = []
    for index, (init, segments) in enumerate(groups):
        part = work / f"part_{index}.mp4"
        with part.open("wb") as out:
            out.write(_clear(_object(bucket, folder + init), key, iv))
            for name in segments:
                out.write(_clear(_object(bucket, folder + name), key, iv))
        parts.append(str(part))
    listing = work / "parts.txt"
    listing.write_text(encoding.concat_list(parts))
    output = work / "recording.mp4"
    run(
        encoding.remux_command(settings.FFMPEG_BIN, parts, str(listing), str(output)),
        timeout=settings.TRANSCODE_TIMEOUT,
    )
    return output


def recordings_folder(org: Any) -> Any:
    from apps.core.tenancy import tenant_context
    from apps.videos.models import Folder

    with tenant_context(org):
        folder = Folder.objects.filter(parent=None, name__iexact=RECORDING_FOLDER).first()
        return folder or Folder.objects.create(name=RECORDING_FOLDER, parent=None)


def recording_title(session: Any) -> str:
    started = session.started_at.astimezone(UTC)
    return f"{session.stream.title} ({started:%Y-%m-%d %H:%M} UTC)"[:255]


def _room_for(org: Any, size: int) -> None:
    """Video plan limits apply; an account with live access but no video plan may still keep
    its recordings (they count towards storage once a video plan is added)."""
    from apps.live import gating
    from apps.videos.services import VideoError, check_can_add

    try:
        check_can_add(org, size)
    except VideoError as exc:
        if exc.code == "plan_inactive" and gating.access(org).allowed:
            return
        raise


@shared_task(base=BaseTask, name="workers.live.record_session")
def record_session(session_pk: int) -> str:
    """Turn an ended broadcast into a video. Idempotent: a session gets at most one video."""
    from apps.core.tenancy import tenant_context
    from apps.license.keys import unwrap
    from apps.license.models import ContentKey
    from apps.live import encoding
    from apps.live.models import LiveSession
    from apps.videos import storage
    from apps.videos.models import Video
    from apps.videos.pipeline import workdir
    from apps.videos.services import VideoError, mark_uploaded

    session = (
        LiveSession.unscoped.select_related("stream__organization", "stream__created_by")
        .filter(pk=session_pk)
        .first()
    )
    if session is None or not session.record or session.status == LiveSession.Status.ACTIVE:
        return "skipped"
    if session.video_id or session.recording_status not in (
        LiveSession.Recording.PENDING,
        LiveSession.Recording.FAILED,
    ):
        return "done"
    if session.segments_deleted_at is not None:
        _fail_recording(session.pk, "The broadcast's segments were already deleted.")
        return "failed"
    marker = session.prefix + encoding.done_marker(session.transcoder_runs)
    waited = timezone.now() - (session.ended_at or timezone.now())
    if (
        session.transcoder_runs
        and storage.head(storage.media_bucket(), marker) is None
        and waited < timedelta(seconds=int(settings.LIVE_RECORDING_WAIT))
    ):
        record_session.apply_async(args=(session.pk,), countdown=RECORDING_RETRY_SECONDS)
        return "waiting"

    claimed = LiveSession.unscoped.filter(
        pk=session.pk, video=None, recording_status=session.recording_status
    ).update(recording_status=LiveSession.Recording.PROCESSING, recording_error="")
    if not claimed:
        return "done"
    stream, org = session.stream, session.stream.organization
    row = ContentKey.unscoped.filter(live_session=session, package="hls").first()
    if row is None:
        _fail_recording(session.pk, "The broadcast never produced media.")
        return "failed"
    try:
        key = unwrap(row.encrypted_key, row.wrapping)
        with workdir("live-rec-") as work:
            output = build_recording(session, key, row.iv, work)
            if output is None:
                _fail_recording(session.pk, "The broadcast never produced media.")
                return "failed"
            size = output.stat().st_size
            _room_for(org, size)
            folder = recordings_folder(org)
            with tenant_context(org):
                video = Video.objects.create(
                    title=recording_title(session),
                    description=stream.description,
                    folder=folder,
                    source_filename="recording.mp4",
                    source_size=size,
                    source_content_type="video/mp4",
                    created_by=stream.created_by,
                    params={"liveStreamId": stream.public_id, "liveSessionId": str(session.pk)},
                )
                video.source_key = storage.source_key(video, "recording.mp4")
                video.save(update_fields=["source_key"])
            storage.upload_file(output, storage.source_bucket(), video.source_key, "video/mp4")
        LiveSession.unscoped.filter(pk=session.pk).update(video=video)
        mark_uploaded(video, size=size)
    except VideoError as exc:
        _fail_recording(session.pk, f"{exc.code}: {exc.message}")
        return "failed"
    except Exception as exc:
        log.exception("live.recording_error", session=session.pk)
        _fail_recording(session.pk, str(exc) or exc.__class__.__name__)
        return "failed"
    log.info("live.recording_created", session=session.pk, video=video.pk)
    return "created"


# ============================================================================= periodic


@shared_task(base=BaseTask, name="workers.live.poll_health")
def poll_health() -> int:
    from apps.live import services

    return services.poll_health()


@shared_task(base=BaseTask, name="workers.live.cleanup_sessions")
def cleanup_sessions() -> int:
    """Delete the live segments of broadcasts that ended more than
    ``LIVE_SEGMENT_RETENTION_HOURS`` ago. A recording still waiting for its segments holds them
    for one more retention period."""
    from django.db.models import Q

    from apps.live.models import LiveSession
    from apps.videos import storage

    hours = int(settings.LIVE_SEGMENT_RETENTION_HOURS)
    now = timezone.now()
    cutoff = now - timedelta(hours=hours)
    waiting = Q(recording_status__in=[LiveSession.Recording.PENDING]) & Q(
        ended_at__gte=now - timedelta(hours=hours * 2)
    )
    rows = (
        LiveSession.unscoped.filter(
            status=LiveSession.Status.ENDED, segments_deleted_at=None, ended_at__lt=cutoff
        )
        .exclude(waiting)
        .exclude(recording_status=LiveSession.Recording.PROCESSING, video=None)
        .exclude(prefix="")
    )
    cleaned = 0
    for session in rows[:200]:
        storage.delete_prefix(storage.media_bucket(), session.prefix)
        LiveSession.unscoped.filter(pk=session.pk).update(segments_deleted_at=now)
        cleaned += 1
    return cleaned


@shared_task(base=BaseTask, name="workers.live.delete_live_prefix")
def delete_live_prefix(prefix: str) -> int:
    """Delete a deleted stream's (``live/{stream}/``) or session's segments."""
    from apps.videos import storage

    if not _LIVE_PREFIX.match(prefix):
        raise ValueError(f"Not a live prefix: {prefix!r}")
    return storage.delete_prefix(storage.media_bucket(), prefix)


if __name__ == "__main__":  # pragma: no cover
    sys.exit(main(sys.argv))
