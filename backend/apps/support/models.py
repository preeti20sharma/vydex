"""Messages from the public site: contact requests and affiliate applications.

These are not tenant data: they arrive before anyone has an account, so they use a plain manager
and are only visible to staff in the admin.
"""

from __future__ import annotations

from django.db import models

from apps.core.models import TimeStampedModel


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
