"""Where content keys come from at playback time.

``ClearKeyProvider`` (the default) unwraps keys we generated at packaging time. That covers HLS
AES-128 and DASH ClearKey, which every browser supports and which stop casual downloading, but
the key is visible to a determined viewer's browser.

Studio-grade DRM (Widevine, FairPlay, PlayReady) needs a licensed multi-DRM vendor. That is a paid
third-party service, so none is wired in: add one by implementing ``DrmProvider`` and selecting it
with ``DRM_PROVIDER``.
"""

from __future__ import annotations

from typing import Protocol

from django.conf import settings

from .keys import unwrap
from .models import ContentKey


class DrmProvider(Protocol):
    name: str

    def keys(self, kids: list[str]) -> dict[str, bytes]:
        """The 16-byte keys for these key ids (32 hex), for ids that exist."""
        ...


class ClearKeyProvider:
    name = "clearkey"

    def keys(self, kids: list[str]) -> dict[str, bytes]:
        rows = ContentKey.unscoped.filter(kid__in=kids).only("kid", "encrypted_key", "wrapping")
        return {row.kid: unwrap(row.encrypted_key, row.wrapping) for row in rows}


class ProviderNotConfigured(RuntimeError):
    pass


def get_provider() -> DrmProvider:
    name = str(getattr(settings, "DRM_PROVIDER", "none") or "none").lower()
    if name in {"none", "clearkey"}:
        return ClearKeyProvider()
    raise ProviderNotConfigured(f"DRM provider {name!r} is not available in this build.")
