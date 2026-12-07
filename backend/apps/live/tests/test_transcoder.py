"""The transcoder MediaMTX runs (``python -m workers.live run``): upload order, the FFmpeg process
lifecycle with a mocked subprocess, hooks. A real-FFmpeg run is at the end, skipped when the
binary is missing."""

from __future__ import annotations

import os
import shutil
import subprocess
from pathlib import Path
from typing import Any
from unittest import mock

import pytest

from apps.live import encoding
from apps.videos import storage
from workers import live as worker

FFMPEG = shutil.which("ffmpeg")


class Recorder:
    def __init__(self) -> None:
        self.calls: list[tuple[str, bytes, str]] = []

    def __call__(self, body: Path | bytes, key: str, content_type: str) -> None:
        data = body.read_bytes() if isinstance(body, Path) else body
        self.calls.append((key, data, content_type))

    @property
    def keys(self) -> list[str]:
        return [k for k, _, _ in self.calls]


def write(root: Path, rel: str, data: bytes | str) -> None:
    path = root / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data.encode() if isinstance(data, str) else data)


def playlist(*segments: str, init: str = "init_1.mp4") -> str:
    lines = ["#EXTM3U", "#EXT-X-VERSION:7", f'#EXT-X-MAP:URI="{init}"']
    lines += [f"#EXTINF:4.0,\n{s}" for s in segments]
    return "\n".join(lines) + "\n"


# ----------------------------------------------------------------------------- uploader


def test_uploader_sends_media_before_playlists_and_master_last(tmp_path: Path) -> None:
    put = Recorder()
    uploader = worker.Uploader(tmp_path, "live/1/2/", ["720p", "360p"], "#EXTM3U\nmaster\n", put)
    assert uploader.scan() == 0  # nothing written yet

    write(tmp_path, "hls/720p/init_1.mp4", b"init720")
    write(tmp_path, "hls/720p/seg_00000000.m4s", b"s0")
    write(tmp_path, "hls/720p/index.m3u8", playlist("seg_00000000.m4s"))
    uploader.scan()
    assert put.keys == [
        "live/1/2/hls/720p/init_1.mp4",
        "live/1/2/hls/720p/seg_00000000.m4s",
        "live/1/2/hls/720p/index.m3u8",
    ]  # no master until every rendition has a playlist

    write(tmp_path, "hls/360p/init_1.mp4", b"init360")
    write(tmp_path, "hls/360p/seg_00000000.m4s", b"t0")
    write(tmp_path, "hls/360p/index.m3u8", playlist("seg_00000000.m4s"))
    put.calls.clear()
    uploader.scan()
    assert put.keys[-1] == "live/1/2/hls/master.m3u8"
    assert put.keys.index("live/1/2/hls/360p/seg_00000000.m4s") < put.keys.index(
        "live/1/2/hls/360p/index.m3u8"
    )
    assert dict((k, t) for k, _, t in put.calls)["live/1/2/hls/master.m3u8"] == (
        "application/vnd.apple.mpegurl"
    )

    put.calls.clear()
    assert uploader.scan() == 0  # unchanged playlists: nothing to do

    write(tmp_path, "hls/720p/seg_00000001.m4s", b"s1")
    write(tmp_path, "hls/720p/index.m3u8", playlist("seg_00000000.m4s", "seg_00000001.m4s"))
    uploader.scan()
    assert put.keys == ["live/1/2/hls/720p/seg_00000001.m4s", "live/1/2/hls/720p/index.m3u8"]


def test_uploader_skips_unsafe_and_vanished_references(tmp_path: Path) -> None:
    put = Recorder()
    uploader = worker.Uploader(tmp_path, "p/", ["720p"], "m", put)
    write(tmp_path, "hls/720p/init_1.mp4", b"i")
    write(tmp_path, "secret.bin", b"nope")
    write(
        tmp_path,
        "hls/720p/index.m3u8",
        playlist("../../secret.bin", "seg_00000000.m4s", "https://evil.example/x.m4s"),
    )
    uploader.scan()
    assert put.keys == ["p/hls/720p/init_1.mp4", "p/hls/720p/index.m3u8", "p/hls/master.m3u8"]


def test_finish_uploads_the_rest_then_the_done_marker(tmp_path: Path) -> None:
    put = Recorder()
    uploader = worker.Uploader(tmp_path, "p/", ["720p"], "m", put)
    write(tmp_path, "hls/720p/init_2.mp4", b"i")
    write(tmp_path, "hls/720p/seg_01000000.m4s", b"s")
    write(
        tmp_path,
        "hls/720p/index.m3u8",
        playlist("seg_01000000.m4s", init="init_2.mp4") + "#EXT-X-ENDLIST\n",
    )
    uploader.finish(2)
    assert put.keys[-1] == "p/hls/_done_2"
    assert "p/hls/720p/seg_01000000.m4s" in put.keys


# ----------------------------------------------------------------------------- the process


def job(prefix: str = "live/5/9/", run: int = 1) -> dict[str, Any]:
    renditions = encoding.ladder(1280, 720)[:2]
    return {
        "stream": "a" * 32,
        "session": 9,
        "run": run,
        "output": {"bucket": "test-media", "prefix": prefix},
        "key": {
            "kid": "0" * 32,
            "key": "11" * 16,
            "iv": "22" * 16,
            "uri": "http://testserver/license/v1/keys/" + "0" * 32,
        },
        "segmentSeconds": 4,
        "playlistSize": 450,
        "lowLatency": False,
        "renditions": [
            {"name": r.name, "width": r.width, "height": r.height, "bitrate": r.bitrate,
             "maxrate": r.maxrate}
            for r in renditions
        ],
        "hasAudio": True,
        "record": True,
    }  # fmt: skip


CLEAR_SEGMENT = b"\x00\x00\x00\x10stypmsdh" + b"x" * 100


class FakeFfmpeg:
    """Stands in for ``subprocess.Popen``: writes output after a few polls, then exits."""

    def __init__(self, polls_before_exit: int = 3, code: int = 0) -> None:
        self.polls_before_exit = polls_before_exit
        self.code = code
        self.cmd: list[str] = []
        self.stdin_data = ""
        self.polls = 0
        self.killed = False

    def __call__(self, cmd: list[str], **kwargs: Any) -> FakeFfmpeg:
        self.cmd = cmd
        self.stdout = iter(["frame=10\n", "fps=29.5\n", "speed=1.02x\n", "progress=continue\n"])
        self.stdin = self
        self.out = Path(cmd[cmd.index("-hls_segment_filename") + 2]).parents[1]
        return self

    # stdin
    def write(self, data: str) -> None:
        self.stdin_data += data

    def flush(self) -> None:
        pass

    def _produce(self) -> None:
        for folder in sorted((self.out).iterdir()):
            write(folder, "init_1.mp4", b"\x00\x00\x00\x10ftypiso6")
            write(folder, "seg_00000000.m4s", CLEAR_SEGMENT)
            write(folder, "index.m3u8", playlist("seg_00000000.m4s"))

    def poll(self) -> int | None:
        self.polls += 1
        if self.polls == 2:
            self._produce()
        return self.code if self.polls > self.polls_before_exit else None

    def wait(self, timeout: float | None = None) -> int:
        return self.code

    def kill(self) -> None:
        self.killed = True

    def terminate(self) -> None:
        self.killed = True


def test_transcoder_runs_ffmpeg_and_uploads_everything(s3: Any, tmp_path: Path) -> None:
    transcoder = worker.Transcoder(job(), "rtsp://localhost:8554/live/x", tmp_path, "live/x")
    fake = FakeFfmpeg()
    with (
        mock.patch.object(worker, "SCAN_SECONDS", 0.01),
        mock.patch.object(worker, "call_hook") as hook,
    ):
        code = transcoder.execute(popen=fake)
    assert code == 0
    assert "-hls_key_info_file" not in fake.cmd
    assert "rtsp://localhost:8554/live/x" in fake.cmd
    assert not (tmp_path / "key.bin").exists()  # the key is never written to disk
    # Segments leave the machine encrypted with the session key; init segments stay clear.
    segment = storage.read_bytes("test-media", "live/5/9/hls/720p/seg_00000000.m4s")
    assert segment is not None
    assert segment != CLEAR_SEGMENT
    assert encoding.decrypt_segment(segment, b"\x11" * 16, "22" * 16) == CLEAR_SEGMENT
    init = storage.read_bytes("test-media", "live/5/9/hls/720p/init_1.mp4")
    assert init is not None
    assert not encoding.is_encrypted_part(init)
    index = (storage.read_bytes("test-media", "live/5/9/hls/720p/index.m3u8") or b"").decode()
    assert f'URI="http://testserver/license/v1/keys/{"0" * 32}",IV=0x{"22" * 16}' in index
    names = sorted(o["Key"] for o in storage.iter_objects("test-media", "live/5/9/"))
    assert "live/5/9/hls/master.m3u8" in names
    assert "live/5/9/hls/720p/seg_00000000.m4s" in names
    assert "live/5/9/hls/480p/index.m3u8" in names
    assert "live/5/9/hls/_done_1" in names
    hook.assert_called_with("stats", {"path": "live/x", "fps": 29.5, "speed": 1.02}, timeout=3)


def test_a_stop_request_lets_ffmpeg_finish_cleanly(s3: Any, tmp_path: Path) -> None:
    transcoder = worker.Transcoder(job(run=2), "in", tmp_path, "live/x")
    fake = FakeFfmpeg(polls_before_exit=10_000)
    transcoder.stop()
    with mock.patch.object(worker, "call_hook"):
        assert transcoder.execute(popen=fake) == 0
    assert fake.stdin_data == "q"
    assert storage.head("test-media", "live/5/9/hls/_done_2") is not None


def test_a_crash_returns_ffmpegs_code(s3: Any, tmp_path: Path) -> None:
    transcoder = worker.Transcoder(job(), "in", tmp_path, "live/x")
    with mock.patch.object(worker, "SCAN_SECONDS", 0.01), mock.patch.object(worker, "call_hook"):
        assert transcoder.execute(popen=FakeFfmpeg(polls_before_exit=1, code=1)) == 1


def test_transcode_calls_the_ready_hook_with_the_probe(tmp_path: Path, settings: Any) -> None:
    settings.MEDIA_WORK_DIR = str(tmp_path)
    settings.LIVE_TRANSCODER_INPUT = "rtsp://127.0.0.1:8554"
    env = {"MTX_PATH": "live/abc", "MTX_SOURCE_ID": "c1", "MTX_SOURCE_TYPE": "rtmpConn"}
    with (
        mock.patch.object(worker, "probe_source", return_value={"width": 1280}) as probe,
        mock.patch.object(worker, "call_hook", return_value=job()) as hook,
        mock.patch.object(worker.Transcoder, "execute", return_value=0),
        mock.patch("signal.signal"),
    ):
        assert worker.transcode(env) == 0
    probe.assert_called_once_with("rtsp://127.0.0.1:8554/live/abc")
    hook.assert_called_once_with(
        "ready",
        {"path": "live/abc", "sourceId": "c1", "sourceType": "rtmpConn", "source": {"width": 1280}},
    )


def test_transcode_stops_when_the_hook_refuses(settings: Any) -> None:
    with (
        mock.patch.object(worker, "probe_source", side_effect=RuntimeError("no input")),
        mock.patch.object(worker, "call_hook", side_effect=worker.HookFailed(404, "unknown")),
        mock.patch.object(worker.time, "sleep") as slept,
    ):
        assert worker.transcode({"MTX_PATH": "live/abc"}) == 1
    slept.assert_called_once()
    assert worker.transcode({}) == 2


def test_call_hook_sends_the_secret(settings: Any) -> None:
    settings.LIVE_HOOK_URL = "http://web:8000/internal/live/"
    settings.LIVE_HOOK_SECRET = "s3cret"
    response = mock.Mock(status_code=200, json=lambda: {"ok": True})
    with mock.patch("requests.post", return_value=response) as post:
        assert worker.call_hook("stats", {"path": "live/x"}) == {"ok": True}
    post.assert_called_once_with(
        "http://web:8000/internal/live/stats",
        json={"path": "live/x"},
        headers={"X-Live-Hook-Secret": "s3cret"},
        timeout=10.0,
    )
    refused = mock.Mock(status_code=403, json=lambda: {"code": "bad_key"})
    with mock.patch("requests.post", return_value=refused), pytest.raises(worker.HookFailed) as exc:
        worker.call_hook("ready", {})
    assert exc.value.status == 403
    assert exc.value.code == "bad_key"


def test_progress_parsing() -> None:
    progress = worker.Progress()
    progress.read(["fps=25.00\n", "speed=0.98x\n", "speed=N/A\n", "bitrate=100kbits/s\n"])
    assert progress.values == {"fps": 25.0, "speed": 0.98}


# ----------------------------------------------------------------------------- real FFmpeg


@pytest.mark.skipif(FFMPEG is None, reason="ffmpeg is not installed")
def test_real_ffmpeg_writes_an_encrypted_ladder_that_remuxes(tmp_path: Path) -> None:
    assert FFMPEG is not None
    source = tmp_path / "source.mp4"
    subprocess.run(  # noqa: S603
        [FFMPEG, "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i",
         "testsrc2=size=640x360:rate=30:duration=6", "-f", "lavfi", "-i",
         "sine=frequency=440:duration=6", "-c:v", "libx264", "-c:a", "aac", "-shortest",
         str(source)],
        check=True,
    )  # fmt: skip
    key, iv = os.urandom(16), os.urandom(16).hex()
    renditions = encoding.ladder(640, 360)
    out = tmp_path / "out"
    for r in renditions:
        (out / "hls" / r.name).mkdir(parents=True)
    cmd = encoding.transcode_command(
        FFMPEG, str(source), str(out), renditions, has_audio=True, seconds=2, list_size=0,
        run=1, low_latency=False,
    )  # fmt: skip
    subprocess.run(cmd, check=True, capture_output=True)  # noqa: S603
    # What the transcoder uploads: encrypted segments, clear init, playlists with the key tag.
    put = Recorder()
    uploader = worker.Uploader(
        out,
        "p/",
        [r.name for r in renditions],
        "m",
        put,
        worker.SegmentKey(key, iv, "https://lic/k"),
    )
    uploader.finish(1)
    uploaded = {k: data for k, data, _ in put.calls}
    name = renditions[0].name
    assert f'URI="https://lic/k",IV=0x{iv}' in uploaded[f"p/hls/{name}/index.m3u8"].decode()
    names = sorted(k.rsplit("/", 1)[1] for k in uploaded if k.startswith(f"p/hls/{name}/"))
    parts = encoding.recording_parts(names)
    assert parts
    assert parts[0][1]
    init, segments = parts[0]
    assert not encoding.is_encrypted_part(uploaded[f"p/hls/{name}/{init}"])
    assert all(encoding.is_encrypted_part(uploaded[f"p/hls/{name}/{s}"]) for s in segments)
    joined = tmp_path / "part_0.mp4"
    with joined.open("wb") as fh:
        for part in [init, *segments]:
            data = uploaded[f"p/hls/{name}/{part}"]
            fh.write(
                encoding.decrypt_segment(data, key, iv)
                if encoding.is_encrypted_part(data)
                else data
            )
    output = tmp_path / "recording.mp4"
    subprocess.run(  # noqa: S603
        encoding.remux_command(FFMPEG, [str(joined)], str(tmp_path / "l.txt"), str(output)),
        check=True,
        capture_output=True,
    )
    assert output.stat().st_size > 1000
