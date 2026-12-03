"""Subscriptions: what an organization may use, and until when.

Phase 3 creates the free trial at signup. Phase 9 adds paid plans, usage metering, top-ups and
invoices on the same model; ``plan_id`` names a plan in ``plans.json``.
"""

from __future__ import annotations

from datetime import datetime

from django.db import models
from django.utils import timezone

from apps.core.models import TenantModel


class Subscription(TenantModel):
    class Kind(models.TextChoices):
        VOD = "vod", "Video hosting"
        LIVE = "live", "Live streaming"

    class Status(models.TextChoices):
        TRIALING = "trialing", "Trial"
        ACTIVE = "active", "Active"
        EXPIRED = "expired", "Expired"
        CANCELLED = "cancelled", "Cancelled"

    kind = models.CharField(max_length=8, choices=Kind.choices, default=Kind.VOD)
    plan_id = models.CharField(max_length=40, help_text="Plan id in plans.json, or 'trial'.")
    status = models.CharField(max_length=12, choices=Status.choices)
    starts_at = models.DateTimeField()
    expires_at = models.DateTimeField()
    bandwidth_gb = models.PositiveIntegerField()
    storage_gb = models.PositiveIntegerField()
    max_videos = models.PositiveIntegerField(null=True, blank=True, help_text="Empty: no limit.")
    seats = models.PositiveIntegerField()
    excluded_features = models.JSONField(
        default=list,
        blank=True,
        help_text='Feature keys this subscription leaves out, e.g. ["fairplay"].',
    )

    class Meta:
        ordering = ("-starts_at",)
        indexes = [models.Index(fields=["status", "expires_at"])]
        constraints = [
            # One current subscription per organization and kind.
            models.UniqueConstraint(
                fields=["organization", "kind"],
                condition=models.Q(status__in=["trialing", "active"]),
                name="uniq_current_subscription",
            )
        ]

    def __str__(self) -> str:
        return f"{self.plan_id} ({self.status}) until {self.expires_at:%Y-%m-%d}"

    @property
    def is_current(self) -> bool:
        return self.status in {self.Status.TRIALING, self.Status.ACTIVE} and not self.has_lapsed()

    def has_lapsed(self, now: datetime | None = None) -> bool:
        return self.expires_at <= (now or timezone.now())

    def days_left(self, now: datetime | None = None) -> int:
        delta = self.expires_at - (now or timezone.now())
        return max(0, delta.days + (1 if delta.seconds else 0))
