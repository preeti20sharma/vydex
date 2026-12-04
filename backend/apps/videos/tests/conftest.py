"""Fixtures for the video library: a mocked S3 (moto), a plan, and a fake FFmpeg/Packager.

``fake_tools`` replaces ``apps.videos.pipeline.run`` with a function that writes plausible output
files for each command, so the whole pipeline (probe, chord of encodes, packaging, finalize) runs
in eager Celery without the binaries. ``test_pipeline_real.py`` runs the real tools when installed.
"""

from __future__ import annotations

import json
import re
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

import pytest
from django.test import override_settings
from moto import mock_aws
from PIL import Image

from apps.accounts.models import Organization
from apps.billing.services import start_trial
from apps.videos import pipeline, storage

S3_SETTINGS = {
    "AWS_ACCESS_KEY_ID": "test",
    "AWS_SECRET_ACCESS_KEY": "test",
    "AWS_S3_REGION_NAME": "us-east-1",
    "AWS_S3_ENDPOINT_URL": None,
    "AWS_S3_PUBLIC_ENDPOINT_URL": None,
    "S3_BUCKET_SOURCE": "test-source",
    "S3_BUCKET_MEDIA": "test-media",
}


@pytest.fixture
def s3(tmp_path: Path) -> Iterator[Any]:
    with override_settings(**S3_SETTINGS, MEDIA_WORK_DIR=str(tmp_path / "work")), mock_aws():
        storage.reset_client()
        client = storage.client()
        client.create_bucket(Bucket="test-source")
        client.create_bucket(Bucket="test-media")
        yield client
    storage.reset_client()


@pytest.fixture
def plan(org: Organization) -> Organization:
    """The trial: 10 GB storage, 4 videos."""
    start_trial(org)
    return org


def keys(client: Any, bucket: str, prefix: str = "") -> list[str]:
    return sorted(o["Key"] for o in storage.iter_objects(bucket, prefix))


PROBE_1080 = {
    "format": {"duration": "20.0", "format_name": "mov,mp4"},
    "streams": [
        {
            "codec_type": "video",
            "codec_name": "h264",
            "width": 1920,
            "height": 1080,
            "avg_frame_rate": "30/1",
        },
        {"codec_type": "audio", "codec_name": "aac"},
    ],
}


def _jpeg(path: Path, width: int, height: int) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.new("RGB", (width, height), (20, 120, 110)).save(path, "JPEG")


class FakeTools:
    """Stands in for ffprobe, ffmpeg and packager; records every command."""

    def __init__(self, probe: dict[str, Any] | None = None, fail_on: str | None = None) -> None:
        self.probe = probe or PROBE_1080
        self.fail_on = fail_on
        self.commands: list[list[str]] = []

    def __call__(
        self,
        cmd: list[str],
        *,
        duration: float = 0.0,
        on_progress: Callable[[float], None] | None = None,
        timeout: float | None = None,
    ) -> str:
        self.commands.append(cmd)
        name = Path(cmd[0]).name
        if self.fail_on and self.fail_on in " ".join(cmd):
            raise pipeline.ToolError(f"{name} exited with 1: simulated failure")
        if on_progress:
            on_progress(0.5)
            on_progress(1.0)
        if name.startswith("ffprobe"):
            return json.dumps(self.probe)
        if name.startswith("packager"):
            for spec in cmd[1:]:
                if spec.startswith("in="):
                    init = re.search(r"init_segment=([^,]+)", spec)
                    assert init
                    seg = Path(init.group(1))
                    seg.parent.mkdir(parents=True, exist_ok=True)
                    seg.write_bytes(b"init")
                    (seg.parent / "1.m4s").write_bytes(b"x" * 1000)
                    playlist = re.search(r"playlist_name=([^,]+)", spec)
                    if playlist:
                        (seg.parent / Path(playlist.group(1)).name).write_text(
                            '#EXTM3U\n#EXT-X-KEY:METHOD=SAMPLE-AES,URI="skd://x"\n1.m4s\n'
                        )
            if "--mpd_output" in cmd:
                mpd = Path(cmd[cmd.index("--mpd_output") + 1])
                mpd.write_text("<MPD><ContentProtection/></MPD>")
            if "--hls_master_playlist_output" in cmd:
                master = Path(cmd[cmd.index("--hls_master_playlist_output") + 1])
                master.write_text("#EXTM3U\n")
            return ""
        # ffmpeg
        out = Path(cmd[-1])
        if "-hls_key_info_file" in cmd:
            out.parent.mkdir(parents=True, exist_ok=True)
            out.write_text('#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="k"\nseg_00000.ts\n')
            (out.parent / "seg_00000.ts").write_bytes(b"t" * 2000)
        elif "tile=" in " ".join(cmd):
            _jpeg(Path(str(out).replace("%03d", "001")), 1600, 900)
        elif "-frames:v" in cmd:
            width = int(re.search(r"scale=(\d+)", " ".join(cmd)).group(1))  # type: ignore[union-attr]
            _jpeg(out, width, width * 9 // 16)
        elif str(out) not in {"NUL", "/dev/null"}:
            out.parent.mkdir(parents=True, exist_ok=True)
            out.write_bytes(b"m" * 5000)
        return ""


@pytest.fixture
def fake_tools(monkeypatch: pytest.MonkeyPatch) -> FakeTools:
    tools = FakeTools()
    monkeypatch.setattr(pipeline, "run", tools)
    monkeypatch.setattr("workers.media.run", tools)
    monkeypatch.setattr("workers.packaging.run", tools)
    return tools
