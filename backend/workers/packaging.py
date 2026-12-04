"""Packaging tasks on the ``packaging`` queue (the media worker image, which has FFmpeg and Shaka
Packager).

``package`` writes two encrypted packages of the same renditions, each with its own content key.

Without a DRM provider (the "Encrypted" tier), keys we generate and wrap in ``ContentKey``:
  hls/   master.m3u8 + {240p,…}/index.m3u8 + AES-128 TS segments (FFmpeg HLS muxer)
  dash/  manifest.mpd + CMAF segments, CENC with a raw key signalled as ClearKey (Shaka Packager)

With a configured DRM provider (``DRM_PROVIDER``) and a plan that includes DRM, keys from
``provider.get_keys(content_id)``, one per package (the key itself is not stored: the row records
the key id with ``wrapping="drm"``):
  hls/   master.m3u8 + {240p,…}/index.m3u8 + CMAF segments, CBCS for FairPlay (Shaka Packager)
  dash/  manifest.mpd + CMAF segments, CENC with Widevine and PlayReady PSSH (Shaka Packager)

Live broadcasts are packaged by ``workers.live`` and stay on AES-128 HLS.
"""

from __future__ import annotations

from pathlib import Path

import structlog
from celery import shared_task
from django.conf import settings
from django.utils import timezone

from apps.license import drm
from apps.license.keys import generate_key, unwrap, wrap
from apps.license.models import ContentKey
from apps.license.providers import CENC_SYSTEMS, DRM_WRAPPING, DrmProvider, drm_provider
from apps.videos import encoding, signals, storage
from apps.videos.models import Package, Rendition, Video, VideoStatus
from apps.videos.pipeline import Reporter, load, run, set_status, workdir
from workers.base import PipelineTask
from workers.media import probe_of, work_key

log = structlog.get_logger(__name__)


def content_key(video: Video, package: str) -> tuple[ContentKey, bytes]:
    """The version's key for one package, created once (re-runs reuse it)."""
    existing = ContentKey.unscoped.filter(
        video=video, version=video.version, package=package
    ).first()
    if existing is not None and existing.wrapping != DRM_WRAPPING:
        return existing, unwrap(existing.encrypted_key, existing.wrapping)
    if existing is not None:  # a DRM key from a run when DRM was on: start again without it
        existing.delete()
    generated = generate_key()
    encrypted, wrapping = wrap(generated.key)
    row = ContentKey.unscoped.create(
        organization_id=video.organization_id,
        video=video,
        version=video.version,
        package=package,
        kid=generated.kid,
        encrypted_key=encrypted,
        wrapping=wrapping,
        iv=generated.iv if package == Package.HLS else "",
    )
    return row, generated.key


def drm_key(video: Video, package: str, provider: DrmProvider) -> encoding.DrmKey:
    """The provider's key for one package. The row keeps only the key id, so the session knows
    the package is DRM-protected; the key stays with the provider."""
    got = provider.get_keys(drm.content_id(video, package))
    ContentKey.unscoped.update_or_create(
        video=video,
        version=video.version,
        package=package,
        defaults={
            "organization_id": video.organization_id,
            "kid": got.kid,
            "encrypted_key": "",
            "wrapping": DRM_WRAPPING,
            "iv": got.iv if package == Package.HLS else "",
        },
    )
    fairplay = got.systems.get("fairplay")
    return encoding.DrmKey(
        kid_hex=got.kid,
        key_hex=got.key.hex(),
        iv_hex=got.iv if package == Package.HLS else "",
        pssh_hex=got.pssh_hex(CENC_SYSTEMS) if package == Package.DASH else "",
        key_uri=fairplay.key_uri if fairplay and package == Package.HLS else "",
    )


def drm_for(video: Video) -> DrmProvider | None:
    """The DRM provider to package this video with, or None for the Encrypted tier."""
    provider = drm_provider()
    if provider is None or not drm.drm_allowed(str(video.organization_id)):
        return None
    return provider


def hls_key_uri(kid: str) -> str:
    """Where players fetch the HLS key; the license service answers it for a valid session."""
    return f"{settings.LICENSE_URL.rstrip('/')}/v1/keys/{kid}"


def _dir_size(path: Path) -> int:
    return sum(p.stat().st_size for p in path.rglob("*") if p.is_file())


def _record(
    video: Video, package: str, kind: str, target: encoding.Target | None, size: int, prefix: str
) -> None:
    bitrate = target.rung.bitrate if target else encoding.AUDIO_BITRATE
    Rendition.unscoped.update_or_create(
        video=video,
        version=video.version,
        package=package,
        kind=kind,
        height=target.height if target else None,
        defaults={
            "organization_id": video.organization_id,
            "width": target.width if target else None,
            "bitrate": bitrate,
            "codecs": "avc1.640028" if target else "mp4a.40.2",
            "size_bytes": size,
            "prefix": prefix,
        },
    )


def _hls_aes(
    video: Video,
    d: Path,
    hls_root: Path,
    inputs: list[tuple[encoding.Target, str]],
    audio: str | None,
    report: Reporter,
) -> None:
    """HLS with AES-128 (FFmpeg's HLS muxer), one rendition at a time."""
    hls_key, hls_secret = content_key(video, Package.HLS)
    key_file = d / "keys" / "hls.key"
    key_file.parent.mkdir(parents=True, exist_ok=True)
    key_file.write_bytes(hls_secret)
    key_info = d / "keys" / "hls.keyinfo"
    key_info.write_text(encoding.hls_key_info(hls_key_uri(hls_key.kid), str(key_file), hls_key.iv))
    variants = []
    for i, (target, src) in enumerate(inputs):
        out = hls_root / target.rung.name
        out.mkdir(parents=True, exist_ok=True)
        run(
            encoding.hls_rendition_command(
                settings.FFMPEG_BIN, src, audio, str(key_info), out.as_posix()
            ),
            timeout=settings.TRANSCODE_TIMEOUT,
        )
        variants.append(encoding.HlsVariant(target, f"{target.rung.name}/index.m3u8"))
        report(0.15 + 0.35 * (i + 1) / len(inputs))
    (hls_root / "master.m3u8").write_text(encoding.hls_master(variants, video.has_audio))
    # The key file must never be uploaded next to the segments.
    key_file.unlink()


@shared_task(base=PipelineTask, name="workers.packaging.package")
def package(video_pk: int, version: int, *_header_results: object) -> None:
    video = load(video_pk, version)
    if video is None:
        return
    report = Reporter(video, "package")
    targets = encoding.ladder_for(probe_of(video))
    media = storage.media_bucket()
    base = storage.video_prefix(video)

    with workdir("package-") as d:
        # Inputs: the encoded renditions from the work prefix.
        inputs: list[tuple[encoding.Target, str]] = []
        for target in targets:
            path = d / "in" / f"{target.rung.name}.mp4"
            storage.download(media, work_key(video, target.rung.name), path)
            inputs.append((target, str(path)))
        audio: str | None = None
        if video.has_audio:
            audio_path = d / "in" / "audio.mp4"
            storage.download(media, work_key(video, "audio"), audio_path)
            audio = str(audio_path)
        report(0.15, force=True)

        provider = drm_for(video)
        hls_root = d / "hls"
        if provider is None:
            _hls_aes(video, d, hls_root, inputs, audio, report)
        else:
            hls_root.mkdir(parents=True, exist_ok=True)
            run(
                encoding.fairplay_hls_package_command(
                    settings.SHAKA_PACKAGER_BIN,
                    inputs,
                    audio,
                    hls_root.as_posix(),
                    drm_key(video, Package.HLS, provider),
                ),
                timeout=settings.TRANSCODE_TIMEOUT,
            )
        storage.upload_tree(hls_root, media, f"{base}hls/")
        for target, _ in inputs:
            _record(
                video,
                Package.HLS,
                "video",
                target,
                _dir_size(hls_root / target.rung.name),
                f"{base}hls/{target.rung.name}/",
            )
        report(0.6, force=True)

        # DASH: ClearKey (CENC with our key), or CENC with the provider's key and PSSH.
        dash_root = d / "dash"
        dash_root.mkdir()
        if provider is None:
            dash_key, dash_secret = content_key(video, Package.DASH)
            command = encoding.dash_package_command(
                settings.SHAKA_PACKAGER_BIN,
                inputs,
                audio,
                dash_root.as_posix(),
                dash_key.kid,
                dash_secret.hex(),
            )
        else:
            command = encoding.drm_dash_package_command(
                settings.SHAKA_PACKAGER_BIN,
                inputs,
                audio,
                dash_root.as_posix(),
                drm_key(video, Package.DASH, provider),
            )
        run(command, timeout=settings.TRANSCODE_TIMEOUT)
        storage.upload_tree(dash_root, media, f"{base}dash/")
        for target, _ in inputs:
            _record(
                video,
                Package.DASH,
                "video",
                target,
                _dir_size(dash_root / target.rung.name),
                f"{base}dash/{target.rung.name}/",
            )
        if audio:
            _record(
                video,
                Package.DASH,
                "audio",
                None,
                _dir_size(dash_root / "audio"),
                f"{base}dash/audio/",
            )
    report(1.0, force=True)


@shared_task(base=PipelineTask, name="workers.packaging.finalize")
def finalize(video_pk: int, version: int, *_previous: object) -> None:
    video = load(video_pk, version)
    if video is None or video.status == VideoStatus.READY:
        return
    storage.delete_prefix(storage.media_bucket(), storage.work_prefix(video, version))
    outputs = storage.prefix_size(storage.media_bucket(), storage.video_prefix(video))
    set_status(
        video,
        VideoStatus.READY,
        progress=100,
        ready_at=timezone.now(),
        storage_bytes=video.source_size + outputs,
    )
    log.info("pipeline.ready", video=video.pk, version=version, bytes=video.storage_bytes)
    signals.video_ready.send(sender=Video, video=video)
