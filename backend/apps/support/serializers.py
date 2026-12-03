from __future__ import annotations

from typing import Any

from rest_framework import serializers

from .models import AffiliateApplication, ContactRequest


class _SiteFormSerializer(serializers.ModelSerializer[Any]):
    """Fields every site form sends besides its own: the Turnstile token and the page path."""

    turnstileToken = serializers.CharField(write_only=True, max_length=2048)
    page = serializers.CharField(required=False, allow_blank=True, max_length=300)


class ContactRequestSerializer(_SiteFormSerializer):
    class Meta:
        model = ContactRequest
        fields = ("name", "email", "company", "phone", "topic", "message", "page", "turnstileToken")


class AffiliateApplicationSerializer(_SiteFormSerializer):
    audienceSize = serializers.ChoiceField(
        source="audience_size", choices=AffiliateApplication.AudienceSize.choices
    )

    class Meta:
        model = AffiliateApplication
        fields = ("name", "email", "website", "audienceSize", "promotion", "page", "turnstileToken")
