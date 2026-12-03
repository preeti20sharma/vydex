from __future__ import annotations

from typing import Any

from cryptography.fernet import Fernet
from django.conf import settings
from django.core.checks import CheckMessage, Error, register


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
