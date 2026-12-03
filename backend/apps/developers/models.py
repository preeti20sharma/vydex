"""API keys for the public API (``Authorization: Apisecret <key>``).

A key looks like ``vsk_<prefix>_<secret>``. Only the prefix (to find the row) and a SHA-256 hash
of the whole key are stored; the key itself is shown once, when it is created.
"""

from __future__ import annotations

from django.conf import settings
from django.db import models

from apps.core.models import TenantModel


class ApiKeyLevel(models.TextChoices):
    """Each level includes everything below it."""

    VIEWER = "viewer", "Viewer"
    OTP_CREATOR = "otpCreator", "OTP creator"
    UPLOADER = "uploader", "Uploader"
    EDITOR = "editor", "Editor"


LEVEL_ORDER = [
    ApiKeyLevel.VIEWER,
    ApiKeyLevel.OTP_CREATOR,
    ApiKeyLevel.UPLOADER,
    ApiKeyLevel.EDITOR,
]


def level_allows(level: str, needed: str) -> bool:
    return LEVEL_ORDER.index(ApiKeyLevel(level)) >= LEVEL_ORDER.index(ApiKeyLevel(needed))


class ApiKey(TenantModel):
    name = models.CharField(max_length=100)
    level = models.CharField(max_length=20, choices=ApiKeyLevel.choices)
    prefix = models.CharField(max_length=16, unique=True)
    key_hash = models.CharField(max_length=64)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    last_used_at = models.DateTimeField(null=True, blank=True)
    revoked_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ("-created_at",)

    def __str__(self) -> str:
        return f"{self.name} ({self.prefix})"

    @property
    def is_active(self) -> bool:
        return self.revoked_at is None
