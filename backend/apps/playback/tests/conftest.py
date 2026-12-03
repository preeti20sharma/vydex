"""A ready, packaged video with real (wrapped) content keys and manifests in mocked S3."""

from __future__ import annotations

from collections.abc import Iterator
from dataclasses import dataclass
from typing import Any

import pytest
from django.core.cache import cache
from rest_framework.test import APIClient

from apps.accounts.models import Organization, User
from apps.core.tenancy import tenant_context
from apps.developers.models import ApiKeyLevel
from apps.developers.services import create_key
from apps.license.keys import generate_key, wrap
from apps.license.models import ContentKey
from apps.videos import storage
from apps.videos.models import FileKind, MediaFile, Video, VideoStatus
from apps.videos.tests.conftest import plan, s3  # noqa: F401  (fixtures)
from workers.packaging import hls_key_uri


@pytest.fixture(autouse=True)
def _fresh_cache() -> Iterator[None]:
    cache.clear()
    yield
    cache.clear()


@dataclass
class Packaged:
    video: Video
    hls_kid: str
    hls_key: bytes
    dash_kid: str
    dash_key: bytes
    prefix: str


@pytest.fixture
def packaged(plan: Organization, s3: Any) -> Packaged:  # noqa: F811
    with tenant_context(plan):
        video = Video.objects.create(
            title="Lesson 1", status=VideoStatus.READY, duration=20, width=1920, height=1080
        )
    prefix = storage.video_prefix(video)
    made = {}
    for package in ("hls", "dash"):
        key = generate_key()
        encrypted, wrapping = wrap(key.key)
        ContentKey.unscoped.create(
            organization=plan,
            video=video,
            version=video.version,
            package=package,
            kid=key.kid,
            encrypted_key=encrypted,
            wrapping=wrapping,
            iv=key.iv,
        )
        made[package] = key
    bucket = storage.media_bucket()
    hls = made["hls"]
    storage.upload_bytes(
        b"#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=800000\n720/index.m3u8\n",
        bucket,
        f"{prefix}hls/master.m3u8",
        "application/vnd.apple.mpegurl",
    )
    storage.upload_bytes(
        (
            f'#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="{hls_key_uri(hls.kid)}",IV=0x{hls.iv}\n'
            "#EXTINF:6.0,\nseg_00000.ts\n#EXT-X-ENDLIST\n"
        ).encode(),
        bucket,
        f"{prefix}hls/720/index.m3u8",
        "application/vnd.apple.mpegurl",
    )
    storage.upload_bytes(b"segment", bucket, f"{prefix}hls/720/seg_00000.ts", "video/mp2t")
    storage.upload_bytes(b"<MPD/>", bucket, f"{prefix}dash/manifest.mpd", "application/dash+xml")
    storage.upload_bytes(b"WEBVTT\n", bucket, f"{prefix}sprites/sprites.vtt", "text/vtt")
    MediaFile.unscoped.create(
        organization=plan,
        video=video,
        version=video.version,
        kind=FileKind.SPRITE_VTT,
        bucket=bucket,
        key=f"{prefix}sprites/sprites.vtt",
    )
    poster = MediaFile.unscoped.create(
        organization=plan,
        video=video,
        version=video.version,
        kind=FileKind.POSTER,
        bucket=bucket,
        key=f"{prefix}posters/poster_1280.jpg",
        width=1280,
    )
    Video.unscoped.filter(pk=video.pk).update(poster=poster)
    video.refresh_from_db()
    return Packaged(
        video=video,
        hls_kid=hls.kid,
        hls_key=hls.key,
        dash_kid=made["dash"].kid,
        dash_key=made["dash"].key,
        prefix=prefix,
    )


@pytest.fixture
def api_secret(plan: Organization, owner: User) -> str:  # noqa: F811
    return create_key(plan, "Server", ApiKeyLevel.OTP_CREATOR, owner).secret


@pytest.fixture
def server(api_secret: str) -> APIClient:
    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION=f"Apisecret {api_secret}")
    return client


@pytest.fixture
def player() -> APIClient:
    """The player iframe: no cookies, its own user agent."""
    return APIClient(HTTP_USER_AGENT="Mozilla/5.0 Player test", REMOTE_ADDR="203.0.113.7")
