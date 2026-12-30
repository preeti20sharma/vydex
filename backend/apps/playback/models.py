"""Player profiles, watermark templates and quick-embed links.

Dynamic OTPs (minted by a customer's server for one viewer) and playback sessions are short-lived
and live in the cache; see ``apps.playback.otp`` and ``apps.playback.sessions``. Quick-embed links
are long-lived OTPs created in the dashboard, so they are rows here that can be listed and revoked.
"""

from __future__ import annotations

from django.conf import settings
from django.db import models
from django.db.models import Q

from apps.core.models import TenantModel


class PlaybackSettings(TenantModel):
    """Rules for every video of an organization. No row means the defaults."""

    domains = models.JSONField(
        default=list, help_text="Registered websites. Videos play only there; empty allows any."
    )

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["organization"], name="one_playback_settings")
        ]

    def __str__(self) -> str:
        return f"Playback settings {self.pk}"


class PlayerProfile(TenantModel):
    """Named player look and controls. One can be the organization's default."""

    name = models.CharField(max_length=80)
    is_default = models.BooleanField(default=False)
    options = models.JSONField(default=dict, help_text="See apps.playback.theme.DEFAULT_THEME")

    class Meta:
        ordering = ("-is_default", "name")
        constraints = [
            models.UniqueConstraint(
                fields=["organization"], condition=Q(is_default=True), name="one_default_player"
            )
        ]

    def __str__(self) -> str:
        return self.name


class WatermarkTemplate(TenantModel):
    """Reusable watermark layers, referenced from the OTP API as ``watermarkTemplateId``."""

    name = models.CharField(max_length=80)
    layers = models.JSONField(default=list, help_text="See apps.playback.watermark")

    class Meta:
        ordering = ("name",)

    def __str__(self) -> str:
        return self.name


class QuickEmbed(TenantModel):
    """A static OTP made in the dashboard (Embed page). The token is shown once; only its hash
    is kept, so a lost link is revoked and replaced rather than recovered."""

    video = models.ForeignKey("videos.Video", on_delete=models.CASCADE, related_name="+")
    label = models.CharField(max_length=80, blank=True)
    token_hash = models.CharField(max_length=64, unique=True)
    claims = models.JSONField(default=dict)
    expires_at = models.DateTimeField()
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    last_used_at = models.DateTimeField(null=True, blank=True)
    revoked_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ("-created_at",)

    def __str__(self) -> str:
        return self.label or f"Quick embed {self.pk}"
