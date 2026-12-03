"""Content-key wrapping and the deploy check that guards it."""

from __future__ import annotations

from typing import Any

import pytest
from cryptography.fernet import Fernet
from django.test import override_settings

from apps.license import keys
from apps.license.checks import content_key_wrapping_configured


def test_generated_keys_are_random_and_sized() -> None:
    a, b = keys.generate_key(), keys.generate_key()
    assert len(a.key) == 16
    assert len(a.kid) == 32
    assert len(a.iv) == 32
    assert a.kid != b.kid
    assert a.key != b.key


def test_local_wrapping_round_trips_and_hides_the_key() -> None:
    key = keys.generate_key().key
    with override_settings(FIELD_ENCRYPTION_KEY=Fernet.generate_key().decode(), KMS_KEY_ID=""):
        wrapped, mode = keys.wrap(key)
        assert mode == "local"
        assert key.hex() not in wrapped
        assert keys.unwrap(wrapped, mode) == key


def test_kms_wrapping_uses_kms(monkeypatch: pytest.MonkeyPatch) -> None:
    calls: list[str] = []

    class FakeKms:
        def encrypt(self, KeyId: str, Plaintext: bytes) -> dict[str, Any]:
            calls.append(KeyId)
            return {"CiphertextBlob": b"wrapped:" + Plaintext[::-1]}

        def decrypt(self, CiphertextBlob: bytes) -> dict[str, Any]:
            return {"Plaintext": CiphertextBlob.removeprefix(b"wrapped:")[::-1]}

    monkeypatch.setattr(keys, "_kms", FakeKms)
    with override_settings(KMS_KEY_ID="alias/vaultstream"):
        wrapped, mode = keys.wrap(b"0123456789abcdef")
        assert mode == "kms"
        assert calls == ["alias/vaultstream"]
        assert keys.unwrap(wrapped, mode) == b"0123456789abcdef"


@pytest.mark.parametrize(
    ("kms", "field", "ids"),
    [("", "", ["license.E001"]), ("", "not-a-key", ["license.E002"]), ("alias/x", "", [])],
)
def test_deploy_check(kms: str, field: str, ids: list[str]) -> None:
    with override_settings(KMS_KEY_ID=kms, FIELD_ENCRYPTION_KEY=field):
        assert [m.id for m in content_key_wrapping_configured(None)] == ids
    with override_settings(KMS_KEY_ID="", FIELD_ENCRYPTION_KEY=Fernet.generate_key().decode()):
        assert content_key_wrapping_configured(None) == []
