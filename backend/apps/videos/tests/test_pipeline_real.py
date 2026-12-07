"""The pipeline with the real FFmpeg and Shaka Packager, against a local S3 (moto server).

Skipped unless both binaries are installed (CI installs them; the media worker image has them).
Checks the output, not just that it exists: the HLS segments decrypt with the stored key and IV,
and the DASH manifest carries the stored key id. Then plays it the way the player does: OTP,
session, the manifest through the media proxy, and the key from the license endpoint.
"""

from __future__ import annotations

import re
import shutil
import subprocess
import uuid
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

import pytest
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
from django.conf import settings
from django.test import override_settings
from rest_framework.test import APIClient

from apps.accounts.models import Organization, User
from apps.core.tenancy import tenant_context
from apps.developers.services import create_key
from apps.license.keys import unwrap
from apps.license.models import ContentKey
from apps.videos import services, storage
from apps.videos.models import Video, VideoStatus

pytestmark = [
    pytest.mark.django_db,
    pytest.mark.skipif(
        not (
            shutil.which(settings.FFMPEG_BIN)
            and shutil.which(settings.FFPROBE_BIN)
            and shutil.which(settings.SHAKA_PACKAGER_BIN)
        ),
        reason="FFmpeg, ffprobe and Shaka Packager are not installed",
    ),
]


@pytest.fixture
def s3_server(tmp_path: Path) -> Iterator[Any]:
    from moto.server import ThreadedMotoServer

    server = ThreadedMotoServer(ip_address="127.0.0.1", port=0)
    server.start()
    host, port = server.get_host_and_port()
    with override_settings(
        AWS_ACCESS_KEY_ID="test",
        AWS_SECRET_ACCESS_KEY="test",
        AWS_S3_ENDPOINT_URL=f"http://{host}:{port}",
        AWS_S3_PUBLIC_ENDPOINT_URL=None,
        S3_BUCKET_SOURCE="real-source",
        S3_BUCKET_MEDIA="real-media",
        MEDIA_WORK_DIR=str(tmp_path / "work"),
        TRANSCODE_MODE="crf",
    ):
        storage.reset_client()
        client = storage.client()
        client.create_bucket(Bucket="real-source")
        client.create_bucket(Bucket="real-media")
        yield client
    storage.reset_client()
    server.stop()


def test_real_pipeline_encrypts_both_packages(
    plan: Organization,
    owner: User,
    s3_server: Any,
    tmp_path: Path,
    django_capture_on_commit_callbacks: Callable[..., Any],
) -> None:
    clip = tmp_path / "clip.mp4"
    subprocess.run(  # noqa: S603
        [
            settings.FFMPEG_BIN, "-hide_banner", "-loglevel", "error", "-y",
            "-f", "lavfi", "-i", "testsrc2=size=640x360:rate=25:duration=6",
            "-f", "lavfi", "-i", "sine=frequency=440:duration=6",
            "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "aac", "-shortest", str(clip),
        ],
        check=True,
    )  # fmt: skip

    with tenant_context(plan):
        video = Video.objects.create(title="Real clip", source_content_type="video/mp4")
        video.source_key = storage.source_key(video, "clip.mp4")
        video.save()
    storage.upload_file(clip, "real-source", video.source_key, "video/mp4")
    with django_capture_on_commit_callbacks(execute=True):
        services.mark_uploaded(video, size=clip.stat().st_size)

    video.refresh_from_db()
    assert video.status == VideoStatus.READY, video.error_message
    assert (video.width, video.height, video.has_audio) == (640, 360, True)
    assert round(video.duration or 0) == 6
    base = storage.video_prefix(video)
    client = storage.client()

    # HLS: AES-128 with the stored key, IV and the license URL.
    hls_key = ContentKey.unscoped.get(video=video, package="hls")
    playlist = client.get_object(Bucket="real-media", Key=f"{base}hls/360p/index.m3u8")["Body"]
    text = playlist.read().decode()
    assert f'METHOD=AES-128,URI="{settings.LICENSE_URL}/v1/keys/{hls_key.kid}"' in text
    assert f"iv=0x{hls_key.iv}" in text.lower()
    first_segment = re.search(r"^(seg_\d+\.ts)$", text, re.M)
    assert first_segment
    data = client.get_object(Bucket="real-media", Key=f"{base}hls/360p/{first_segment.group(1)}")[
        "Body"
    ].read()
    assert data[0] != 0x47, "segments must not be stored in the clear"
    key = unwrap(hls_key.encrypted_key, hls_key.wrapping)
    decryptor = Cipher(algorithms.AES(key), modes.CBC(bytes.fromhex(hls_key.iv))).decryptor()
    clear = decryptor.update(data) + decryptor.finalize()
    assert clear[0] == 0x47
    assert clear[188] == 0x47

    # DASH: CENC with the stored key id.
    dash_key = ContentKey.unscoped.get(video=video, package="dash")
    mpd = client.get_object(Bucket="real-media", Key=f"{base}dash/manifest.mpd")["Body"].read()
    assert str(uuid.UUID(dash_key.kid)) in mpd.decode().lower()
    assert "urn:mpeg:dash:mp4protection:2011" in mpd.decode()
    assert 'type="static"' in mpd.decode()  # a video on demand, not a live stream

    master = client.get_object(Bucket="real-media", Key=f"{base}hls/master.m3u8")["Body"].read()
    assert b"240p/index.m3u8" in master
    assert b"360p/index.m3u8" in master
    assert video.poster is not None
    assert storage.head("real-media", f"{base}sprites/sprites.vtt")

    # Play it: OTP from "the customer's server", a session from "the player", then the variant
    # playlist through the proxy (key URI bound to the session) and the key itself.
    secret = create_key(plan, "CI", "otpCreator", owner).secret
    server = APIClient(HTTP_AUTHORIZATION=f"Apisecret {secret}")
    minted = server.post(f"/v1/videos/{video.public_id}/otp", {}, format="json").json()
    player = APIClient(HTTP_USER_AGENT="CI player")
    started = player.post(
        "/v1/playback/session",
        {"otp": minted["otp"], "playbackInfo": minted["playbackInfo"]},
        format="json",
    )
    assert started.status_code == 200, started.content
    token = started.json()["sessionToken"]
    variant = player.get(f"/v1/playback/media/{token}/hls/360p/index.m3u8").content.decode()
    key_uri = re.search(r'URI="([^"]+)"', variant)
    assert key_uri
    assert key_uri.group(1).endswith(f"?session={token}")
    served = player.get(key_uri.group(1).replace(settings.LICENSE_URL, "/license"))
    assert served.status_code == 200
    assert served.content == key
    segment = player.get(f"/v1/playback/media/{token}/hls/360p/{first_segment.group(1)}")
    assert segment.status_code == 302
