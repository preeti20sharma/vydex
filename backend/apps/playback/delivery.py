"""How a playback session reaches the packaged files.

``proxy`` (default, and the only mode without a CDN)
    Manifests are served by the API under ``/v1/playback/media/{session}/...`` so it can check the
    session and point HLS key URIs at the license service with the session attached. Segments,
    sprites and posters answer with a short-lived redirect to a presigned object-storage URL.
    The media bucket needs CORS ``GET`` from any origin: a redirected request arrives with
    ``Origin: null``.

``cdn``  (``CDN_BASE_URL``, ``CLOUDFRONT_KEY_PAIR_ID`` and ``CLOUDFRONT_PRIVATE_KEY`` are set)
    The player loads everything straight from CloudFront. The session carries a CloudFront
    custom-policy signature for the video's prefix, valid until the session ends; the player adds
    it to each CDN request. Keys still come only from the license service. HLS manifests still go
    through the API: Safari's native player cannot add the signature or the session itself.
"""

from __future__ import annotations

import base64
import re
from datetime import UTC, datetime, timedelta
from functools import lru_cache
from typing import Any
from urllib.parse import quote

from django.conf import settings

from apps.videos import storage

MEDIA_FOLDERS = ("hls", "dash", "sprites", "posters")
MANIFEST_TYPES = {
    ".m3u8": "application/vnd.apple.mpegurl",
    ".mpd": "application/dash+xml",
    ".vtt": "text/vtt; charset=utf-8",
}
SEGMENT_REDIRECT_SECONDS = 120
_SAFE_PATH = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]*(/[A-Za-z0-9][A-Za-z0-9._-]*)*$")
_KEY_URI = re.compile(r'URI="([^"]+)"')


def mode() -> str:
    cdn = settings.CDN_BASE_URL and settings.CLOUDFRONT_KEY_PAIR_ID
    return "cdn" if cdn and settings.CLOUDFRONT_PRIVATE_KEY else "proxy"


def api_base() -> str:
    return str(settings.API_URL).rstrip("/")


def license_base() -> str:
    return str(settings.LICENSE_URL).rstrip("/")


def safe_path(path: str) -> bool:
    """A relative path under one of the video's media folders, with no tricks."""
    if not path or len(path) > 300 or not _SAFE_PATH.match(path) or ".." in path:
        return False
    return path.split("/", 1)[0] in MEDIA_FOLDERS


def manifest_type(path: str) -> str | None:
    for suffix, content_type in MANIFEST_TYPES.items():
        if path.endswith(suffix):
            return content_type
    return None


# ----------------------------------------------------------------------------- proxy


def proxy_url(token: str, path: str) -> str:
    return f"{api_base()}/v1/playback/media/{token}/{path}"


def rewrite_hls(text: str, token: str) -> str:
    """Attach the session to key URIs on our license service, so even players that cannot add
    headers (Safari's native HLS) can fetch the key. Other URIs are left alone."""
    base = license_base()

    def attach(match: re.Match[str]) -> str:
        uri = match.group(1)
        if not uri.startswith(f"{base}/"):
            return match.group(0)
        joiner = "&" if "?" in uri else "?"
        return f'URI="{uri}{joiner}session={quote(token)}"'

    return "\n".join(
        _KEY_URI.sub(attach, line) if line.startswith("#EXT-X-KEY") else line
        for line in text.splitlines()
    ) + ("\n" if text.endswith("\n") else "")


def redirect_url(prefix: str, path: str) -> str:
    if mode() == "cdn":
        expires_at = datetime.now(UTC) + timedelta(seconds=SEGMENT_REDIRECT_SECONDS)
        return f"{cdn_url(prefix, path)}?{cdn_query(prefix, expires_at)}"
    key = f"{prefix}{path}"
    return storage.presigned_get(storage.media_bucket(), key, SEGMENT_REDIRECT_SECONDS, public=True)


# ----------------------------------------------------------------------------- CloudFront


@lru_cache(maxsize=2)
def _private_key(pem: str) -> Any:
    from cryptography.hazmat.primitives import serialization

    text = pem if "-----BEGIN" in pem else base64.b64decode(pem).decode()
    return serialization.load_pem_private_key(text.encode(), password=None)


def _rsa_signer(message: bytes) -> bytes:
    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.asymmetric import padding

    key = _private_key(str(settings.CLOUDFRONT_PRIVATE_KEY))
    # CloudFront signatures are RSA-SHA1 by definition; this is not a choice we can change.
    return bytes(key.sign(message, padding.PKCS1v15(), hashes.SHA1()))  # noqa: S303


def cdn_url(prefix: str, path: str) -> str:
    return f"{str(settings.CDN_BASE_URL).rstrip('/')}/{prefix}{path}"


def cdn_query(prefix: str, expires_at: datetime) -> str:
    """``Policy=...&Signature=...&Key-Pair-Id=...`` for every object under ``prefix``."""
    from botocore.signers import CloudFrontSigner

    signer = CloudFrontSigner(str(settings.CLOUDFRONT_KEY_PAIR_ID), _rsa_signer)
    resource = cdn_url(prefix, "*")
    policy = signer.build_policy(resource, expires_at)
    signed = signer.generate_presigned_url(resource, policy=policy)
    return signed.split("?", 1)[1]


# ----------------------------------------------------------------------------- per session


def sources(token: str, prefix: str, packages: set[str], expires_at: datetime) -> dict[str, Any]:
    """Manifest URLs and how to reach the rest, for the session response."""
    paths = {"dash": "dash/manifest.mpd", "hls": "hls/master.m3u8"}
    if mode() == "cdn":
        return {
            "mode": "cdn",
            "dash": cdn_url(prefix, paths["dash"]) if "dash" in packages else None,
            "hls": proxy_url(token, paths["hls"]) if "hls" in packages else None,
            "cdnBase": cdn_url(prefix, ""),
            "cdnQuery": cdn_query(prefix, expires_at),
            "thumbnails": cdn_url(prefix, "sprites/sprites.vtt"),
        }
    return {
        "mode": "proxy",
        "dash": proxy_url(token, paths["dash"]) if "dash" in packages else None,
        "hls": proxy_url(token, paths["hls"]) if "hls" in packages else None,
        "cdnBase": None,
        "cdnQuery": None,
        "thumbnails": proxy_url(token, "sprites/sprites.vtt"),
    }


def poster_url(key: str, prefix: str, token: str, seconds: int) -> str:
    if mode() == "cdn" and key.startswith(prefix):
        return cdn_url(prefix, key[len(prefix) :])
    if key.startswith(prefix):
        return proxy_url(token, key[len(prefix) :])
    # A poster kept from an earlier version (custom posters survive re-processing).
    return storage.presigned_get(storage.media_bucket(), key, seconds, public=True)
