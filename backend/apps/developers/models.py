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


# ----------------------------------------------------------------------------- webhooks


class Webhook(TenantModel):
    """An endpoint that receives signed event notifications (Standard Webhooks scheme).

    The signing secret (``whsec_...``) is stored encrypted with ``FIELD_ENCRYPTION_KEY`` and shown
    once. After a rotation the previous secret keeps signing too, until
    ``previous_secret_expires_at``, so receivers can switch without dropping events.
    """

    MAX_PER_ORG = 20

    url = models.URLField(max_length=2000)
    events = models.JSONField(default=list, help_text="Event names, e.g. ['video:ready']")
    description = models.CharField(max_length=255, blank=True)
    active = models.BooleanField(default=True)
    secret_encrypted = models.TextField()
    previous_secret_encrypted = models.TextField(blank=True)
    previous_secret_expires_at = models.DateTimeField(null=True, blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    # Health: failed attempts in a row, since when, and why the endpoint was switched off.
    consecutive_failures = models.PositiveIntegerField(default=0)
    failing_since = models.DateTimeField(null=True, blank=True)
    last_success_at = models.DateTimeField(null=True, blank=True)
    last_failure_at = models.DateTimeField(null=True, blank=True)
    disabled_at = models.DateTimeField(null=True, blank=True)
    disabled_reason = models.CharField(max_length=200, blank=True)

    class Meta:
        ordering = ("-created_at",)

    def __str__(self) -> str:
        return self.url

    def wants(self, event: str) -> bool:
        return self.active and event in (self.events or [])


class DeliveryStatus(models.TextChoices):
    PENDING = "pending", "Pending"
    SUCCEEDED = "succeeded", "Succeeded"
    FAILED = "failed", "Failed"


class WebhookDelivery(TenantModel):
    """One message to one endpoint, with every attempt's latest outcome.

    ``message_id`` is the ``webhook-id`` header: the same across retries of this delivery, so a
    receiver can drop duplicates. A replay is a new delivery with a new id.
    """

    RESPONSE_BODY_LIMIT = 2048

    webhook = models.ForeignKey(Webhook, on_delete=models.CASCADE, related_name="deliveries")
    message_id = models.CharField(max_length=40, unique=True)
    event = models.CharField(max_length=40, db_index=True)
    payload = models.JSONField(help_text="The full request body")
    status = models.CharField(
        max_length=12, choices=DeliveryStatus.choices, default=DeliveryStatus.PENDING
    )
    attempts = models.PositiveSmallIntegerField(default=0)
    response_code = models.PositiveSmallIntegerField(null=True, blank=True)
    response_body = models.TextField(blank=True)
    error = models.CharField(max_length=300, blank=True)
    duration_ms = models.PositiveIntegerField(null=True, blank=True)
    last_attempt_at = models.DateTimeField(null=True, blank=True)
    next_attempt_at = models.DateTimeField(null=True, blank=True, db_index=True)
    is_test = models.BooleanField(default=False)
    replay_of = models.ForeignKey(
        "self", null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )

    class Meta:
        ordering = ("-created_at", "-pk")
        indexes = [
            models.Index(fields=["webhook", "-created_at"]),
            models.Index(fields=["status", "next_attempt_at"]),
        ]

    def __str__(self) -> str:
        return f"{self.event} -> {self.webhook_id} ({self.status})"


# ----------------------------------------------------------------------------- usage


class ApiUsageDaily(TenantModel):
    """Public API calls per key per UTC day. ``throttled`` (429s) is a subset of ``errors``."""

    api_key = models.ForeignKey(ApiKey, on_delete=models.CASCADE, related_name="usage")
    date = models.DateField()
    requests = models.PositiveIntegerField(default=0)
    errors = models.PositiveIntegerField(default=0)
    throttled = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ("date",)
        constraints = [
            models.UniqueConstraint(fields=["api_key", "date"], name="uniq_api_usage_day")
        ]

    def __str__(self) -> str:
        return f"{self.api_key_id} {self.date}: {self.requests}"
