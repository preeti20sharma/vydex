"""Content keys: one per package per video version, stored wrapped (see ``apps.license.keys``)."""

from __future__ import annotations

from django.db import models

from apps.core.models import TenantModel


class ContentKey(TenantModel):
    video = models.ForeignKey("videos.Video", on_delete=models.CASCADE, related_name="keys")
    version = models.PositiveIntegerField()
    package = models.CharField(max_length=8, help_text="hls or dash")
    kid = models.CharField(max_length=32, unique=True, help_text="Key id, 32 hex characters")
    encrypted_key = models.TextField(help_text="The 16-byte key, wrapped by the key-encryption key")
    wrapping = models.CharField(max_length=16, help_text="local or kms")
    iv = models.CharField(max_length=32, blank=True, help_text="HLS AES-128 IV, hex")

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["video", "version", "package"], name="uniq_content_key_per_package"
            )
        ]

    def __str__(self) -> str:
        return f"{self.package} key {self.kid}"
