"""Support: tickets from the dashboard, and messages from the public site.

Contact requests and affiliate applications are not tenant data: they arrive before anyone has an
account, so they use a plain manager and are only visible to staff in the admin. Tickets belong to
an organization; staff answer them in the admin and customers in the dashboard.
"""

from __future__ import annotations

from django.conf import settings
from django.db import models

from apps.core.models import TenantModel, TimeStampedModel


class ContactRequest(TimeStampedModel):
    class Topic(models.TextChoices):
        SALES = "sales", "Pricing and plans"
        DEMO = "demo", "Book a demo"
        SUPPORT = "support", "Help with my account"
        MIGRATION = "migration", "Moving videos from another platform"
        PARTNERSHIP = "partnership", "Partnerships and affiliates"
        OTHER = "other", "Something else"

    name = models.CharField(max_length=200)
    email = models.EmailField()
    company = models.CharField(max_length=200, blank=True)
    phone = models.CharField(max_length=40, blank=True)
    topic = models.CharField(max_length=20, choices=Topic.choices, default=Topic.SALES)
    message = models.TextField(max_length=4000)
    page = models.CharField(
        max_length=300, blank=True, help_text="Site path the form was sent from."
    )
    ip_address = models.GenericIPAddressField(null=True, blank=True)
    user_agent = models.CharField(max_length=400, blank=True)
    handled = models.BooleanField(default=False)

    class Meta:
        ordering = ("-created_at",)

    def __str__(self) -> str:
        return f"{self.get_topic_display()} from {self.email}"


class AffiliateApplication(TimeStampedModel):
    class AudienceSize(models.TextChoices):
        UNDER_1K = "under-1k", "Under 1,000"
        FROM_1K = "1k-10k", "1,000 to 10,000"
        FROM_10K = "10k-100k", "10,000 to 100,000"
        OVER_100K = "over-100k", "Over 100,000"

    class Status(models.TextChoices):
        PENDING = "pending", "Pending review"
        APPROVED = "approved", "Approved"
        REJECTED = "rejected", "Rejected"

    name = models.CharField(max_length=200)
    email = models.EmailField()
    website = models.URLField(max_length=300)
    audience_size = models.CharField(max_length=20, choices=AudienceSize.choices)
    promotion = models.TextField(max_length=4000)
    page = models.CharField(max_length=300, blank=True)
    ip_address = models.GenericIPAddressField(null=True, blank=True)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING)

    class Meta:
        ordering = ("-created_at",)

    def __str__(self) -> str:
        return f"{self.name} <{self.email}>"


class Ticket(TenantModel):
    class Category(models.TextChoices):
        PLAYBACK = "playback", "Playback"
        UPLOAD = "upload", "Uploads and processing"
        LIVE = "live", "Live streaming"
        BILLING = "billing", "Billing and plans"
        API = "api", "API and integrations"
        ACCOUNT = "account", "Account and team"
        OTHER = "other", "Something else"

    class Priority(models.TextChoices):
        LOW = "low", "Low"
        NORMAL = "normal", "Normal"
        HIGH = "high", "High"
        URGENT = "urgent", "Urgent: production is down"

    class Status(models.TextChoices):
        OPEN = "open", "Open"
        ANSWERED = "answered", "Awaiting your reply"
        RESOLVED = "resolved", "Resolved"

    subject = models.CharField(max_length=200)
    category = models.CharField(max_length=12, choices=Category.choices, default=Category.OTHER)
    priority = models.CharField(max_length=8, choices=Priority.choices, default=Priority.NORMAL)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.OPEN)
    requester = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    requester_email = models.EmailField()
    video_id = models.CharField(max_length=64, blank=True, help_text="Video the ticket is about.")
    page_url = models.URLField(max_length=500, blank=True, help_text="Page where it happens.")
    last_activity_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ("-last_activity_at", "-created_at")
        indexes = [models.Index(fields=["organization", "status"])]

    def __str__(self) -> str:
        return f"#{self.pk} {self.subject}"


class TicketMessage(TimeStampedModel):
    """One message on a ticket: the first is the request itself. Staff replies come from the
    admin; their author is shown as the support team."""

    ticket = models.ForeignKey(Ticket, on_delete=models.CASCADE, related_name="messages")
    author = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    is_staff = models.BooleanField(default=False, help_text="Written by the support team.")
    body = models.TextField(max_length=10000)

    class Meta:
        ordering = ("created_at", "id")

    def __str__(self) -> str:
        return f"Message on #{self.ticket_id}"
