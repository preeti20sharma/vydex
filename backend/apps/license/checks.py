from __future__ import annotations

from typing import Any

from cryptography.fernet import Fernet
from django.conf import settings
from django.core.checks import CheckMessage, Error, register
from django.core.checks import Warning as CheckWarning


@register(deploy=True)
def content_key_wrapping_configured(app_configs: Any, **kwargs: Any) -> list[CheckMessage]:
    """Content keys must be wrapped by KMS or a dedicated key, not one derived from SECRET_KEY."""
    if settings.KMS_KEY_ID:
        return []
    key = settings.FIELD_ENCRYPTION_KEY
    if not key:
        return [
            Error(
                "Neither KMS_KEY_ID nor FIELD_ENCRYPTION_KEY is set, so content keys would be "
                "wrapped with a key derived from SECRET_KEY.",
                hint="Set KMS_KEY_ID (AWS KMS) or FIELD_ENCRYPTION_KEY (generate one with "
                '`python -c "from cryptography.fernet import Fernet; '
                'print(Fernet.generate_key().decode())"`).',
                id="license.E001",
            )
        ]
    try:
        Fernet(key.encode())
    except ValueError:
        return [
            Error(
                "FIELD_ENCRYPTION_KEY is not a valid Fernet key.",
                hint="It must be 32 url-safe base64-encoded bytes.",
                id="license.E002",
            )
        ]
    return []


@register(deploy=True)
def drm_provider_usable(app_configs: Any, **kwargs: Any) -> list[CheckMessage]:
    """The mock provider protects nothing, and an unknown or stub provider silently leaves
    playback on the Encrypted tier: say so before a deployment."""
    from .providers import NO_DRM, VENDORS, MockDrmProvider, provider_name

    name = provider_name()
    if name == MockDrmProvider.name:
        return [
            Error(
                "DRM_PROVIDER is 'mock': its licenses are fake JSON and protect nothing.",
                hint="Use DRM_PROVIDER=none (the Encrypted tier) or a configured vendor.",
                id="license.E003",
            )
        ]
    if name in NO_DRM:
        return []
    if name not in VENDORS:
        return [
            Error(
                f"DRM_PROVIDER {name!r} is not a provider this build knows.",
                hint="Use none, or one of: " + ", ".join(VENDORS) + ".",
                id="license.E004",
            )
        ]
    return [
        CheckWarning(
            f"DRM_PROVIDER {name!r} is a documented stub: no vendor API is called, so playback "
            "stays on the Encrypted (AES-128/ClearKey) tier.",
            hint="Implement the vendor in apps/license/providers.py, or set DRM_PROVIDER=none.",
            id="license.W001",
        )
    ]
