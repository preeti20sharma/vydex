"""Content-key generation and envelope encryption.

Content keys (16 random bytes) never touch the database in the clear. They are wrapped with a
key-encryption key:

``kms``    ``KMS_KEY_ID`` is set: AWS KMS encrypts and decrypts (the master key never leaves KMS).
``local``  otherwise: Fernet (AES-128-CBC + HMAC-SHA256) with ``FIELD_ENCRYPTION_KEY``. Without
           that setting, development derives a key from ``SECRET_KEY``; ``check --deploy`` reports
           it (``license.E001``).

The license service (phase 5) unwraps a key only for a valid playback session.
"""

from __future__ import annotations

import base64
import hashlib
import secrets
from dataclasses import dataclass
from typing import Any

from cryptography.fernet import Fernet
from django.conf import settings


@dataclass(frozen=True)
class GeneratedKey:
    kid: str
    key: bytes
    iv: str

    @property
    def key_hex(self) -> str:
        return self.key.hex()


def generate_key() -> GeneratedKey:
    return GeneratedKey(
        kid=secrets.token_hex(16), key=secrets.token_bytes(16), iv=secrets.token_hex(16)
    )


def _fernet() -> Fernet:
    configured = getattr(settings, "FIELD_ENCRYPTION_KEY", "")
    if configured:
        return Fernet(configured.encode())
    derived = hashlib.sha256(f"content-keys:{settings.SECRET_KEY}".encode()).digest()
    return Fernet(base64.urlsafe_b64encode(derived))


def _kms() -> Any:
    import boto3

    return boto3.client("kms", region_name=settings.AWS_S3_REGION_NAME)


def wrapping_mode() -> str:
    return "kms" if getattr(settings, "KMS_KEY_ID", "") else "local"


def wrap(key: bytes) -> tuple[str, str]:
    """Returns ``(encrypted_key, wrapping)`` for storage."""
    if wrapping_mode() == "kms":
        blob = _kms().encrypt(KeyId=settings.KMS_KEY_ID, Plaintext=key)["CiphertextBlob"]
        return base64.b64encode(blob).decode(), "kms"
    return _fernet().encrypt(key).decode(), "local"


def unwrap(encrypted_key: str, wrapping: str) -> bytes:
    if wrapping == "kms":
        blob = base64.b64decode(encrypted_key)
        return bytes(_kms().decrypt(CiphertextBlob=blob)["Plaintext"])
    return _fernet().decrypt(encrypted_key.encode())


def encrypt_text(text: str) -> str:
    """Fernet-encrypt a short secret for a database column (webhook signing secrets).

    Always the local Fernet key, never KMS: these are read on every webhook delivery."""
    return _fernet().encrypt(text.encode()).decode()


def decrypt_text(token: str) -> str:
    return _fernet().decrypt(token.encode()).decode()
