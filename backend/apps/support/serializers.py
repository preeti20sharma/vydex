from __future__ import annotations

from typing import Any

from rest_framework import serializers

from .models import AffiliateApplication, ContactRequest, Ticket, TicketMessage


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


# ----------------------------------------------------------------------------- dashboard tickets


class TicketMessageSerializer(serializers.ModelSerializer[TicketMessage]):
    author = serializers.SerializerMethodField()

    class Meta:
        model = TicketMessage
        fields = ("id", "author", "is_staff", "body", "created_at")
        read_only_fields = fields

    def get_author(self, obj: TicketMessage) -> str:
        if obj.is_staff:
            return "Support team"
        return obj.author.display_name if obj.author else "Former member"


class TicketSerializer(serializers.ModelSerializer[Ticket]):
    requester = serializers.SerializerMethodField()
    replies = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = Ticket
        fields: tuple[str, ...] = (
            "id",
            "subject",
            "category",
            "priority",
            "status",
            "requester",
            "video_id",
            "page_url",
            "replies",
            "created_at",
            "last_activity_at",
        )
        read_only_fields = fields

    def get_requester(self, obj: Ticket) -> str:
        return obj.requester.display_name if obj.requester else obj.requester_email


class TicketDetailSerializer(TicketSerializer):
    messages = TicketMessageSerializer(many=True, read_only=True)

    class Meta(TicketSerializer.Meta):
        fields = (*TicketSerializer.Meta.fields, "messages")
        read_only_fields = fields


class CreateTicketSerializer(serializers.Serializer[Any]):
    subject = serializers.CharField(min_length=4, max_length=200, trim_whitespace=True)
    category = serializers.ChoiceField(choices=Ticket.Category.choices, default="other")
    priority = serializers.ChoiceField(choices=Ticket.Priority.choices, default="normal")
    message = serializers.CharField(min_length=10, max_length=10000, trim_whitespace=True)
    video_id = serializers.CharField(required=False, allow_blank=True, max_length=64)
    page_url = serializers.URLField(required=False, allow_blank=True, max_length=500)


class TicketReplySerializer(serializers.Serializer[Any]):
    message = serializers.CharField(min_length=1, max_length=10000, trim_whitespace=True)


class ChoiceSerializer(serializers.Serializer[Any]):
    value = serializers.CharField()
    label = serializers.CharField()  # type: ignore[assignment]


class SupportInfoSerializer(serializers.Serializer[Any]):
    support_email = serializers.EmailField()
    demo_calendar_url = serializers.CharField(allow_blank=True)
    contact_url = serializers.CharField()
    categories = ChoiceSerializer(many=True)
    priorities = ChoiceSerializer(many=True)
