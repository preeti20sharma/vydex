from __future__ import annotations

from rest_framework import serializers

from apps.developers.models import ApiKey, ApiKeyLevel, Webhook, WebhookDelivery
from apps.developers.webhooks import EVENTS


class ApiKeySerializer(serializers.ModelSerializer[ApiKey]):
    created_by = serializers.SerializerMethodField()
    is_active = serializers.BooleanField(read_only=True)

    class Meta:
        model = ApiKey
        fields = (
            "id",
            "name",
            "level",
            "prefix",
            "created_by",
            "created_at",
            "last_used_at",
            "revoked_at",
            "is_active",
        )
        read_only_fields = fields

    def get_created_by(self, key: ApiKey) -> str | None:
        user = key.created_by
        return (user.full_name or user.email) if user else None


class CreateApiKeySerializer(serializers.Serializer):
    name = serializers.CharField(max_length=100, trim_whitespace=True)
    level = serializers.ChoiceField(choices=ApiKeyLevel.choices)


class CreatedApiKeySerializer(serializers.Serializer):
    key = ApiKeySerializer()
    secret = serializers.CharField(help_text="Shown once. Store it in your server's secrets.")


# ----------------------------------------------------------------------------- webhooks (dashboard)

EVENT_CHOICES = list(EVENTS)


class WebhookSerializer(serializers.ModelSerializer[Webhook]):
    created_by = serializers.SerializerMethodField()
    events = serializers.ListField(child=serializers.ChoiceField(choices=EVENT_CHOICES))

    class Meta:
        model = Webhook
        fields = (
            "id",
            "url",
            "events",
            "description",
            "active",
            "created_by",
            "created_at",
            "updated_at",
            "consecutive_failures",
            "failing_since",
            "last_success_at",
            "last_failure_at",
            "disabled_at",
            "disabled_reason",
            "previous_secret_expires_at",
        )
        read_only_fields = fields

    def get_created_by(self, hook: Webhook) -> str | None:
        user = hook.created_by
        return (user.full_name or user.email) if user else None


class CreateWebhookSerializer(serializers.Serializer):
    url = serializers.URLField(max_length=2000)
    events = serializers.ListField(
        child=serializers.ChoiceField(choices=EVENT_CHOICES), min_length=1
    )
    description = serializers.CharField(required=False, allow_blank=True, max_length=255)


class UpdateWebhookSerializer(serializers.Serializer):
    url = serializers.URLField(max_length=2000, required=False)
    events = serializers.ListField(
        child=serializers.ChoiceField(choices=EVENT_CHOICES), min_length=1, required=False
    )
    description = serializers.CharField(required=False, allow_blank=True, max_length=255)
    active = serializers.BooleanField(required=False)


class CreatedWebhookSerializer(serializers.Serializer):
    webhook = WebhookSerializer()
    secret = serializers.CharField(help_text="whsec_... Shown once. Verify signatures with it.")


class RotatedSecretSerializer(serializers.Serializer):
    secret = serializers.CharField(help_text="The new secret, shown once")
    previous_secret_expires_at = serializers.DateTimeField(
        help_text="Until then every message is signed with both secrets"
    )


class TestWebhookSerializer(serializers.Serializer):
    event = serializers.ChoiceField(choices=EVENT_CHOICES, default="video:ready")


class WebhookEventSerializer(serializers.Serializer):
    name = serializers.CharField()
    description = serializers.CharField()


class WebhookDeliverySerializer(serializers.ModelSerializer[WebhookDelivery]):
    webhook_url = serializers.CharField(source="webhook.url", read_only=True)

    class Meta:
        model = WebhookDelivery
        fields: tuple[str, ...] = (
            "id",
            "webhook",
            "webhook_url",
            "message_id",
            "event",
            "status",
            "attempts",
            "response_code",
            "error",
            "duration_ms",
            "last_attempt_at",
            "next_attempt_at",
            "is_test",
            "replay_of",
            "created_at",
        )
        read_only_fields = fields


class WebhookDeliveryDetailSerializer(WebhookDeliverySerializer):
    payload = serializers.JSONField(read_only=True, help_text="The exact body that was sent")

    class Meta(WebhookDeliverySerializer.Meta):
        fields = (*WebhookDeliverySerializer.Meta.fields, "payload", "response_body")
        read_only_fields = fields


class WebhookDeliveryPageSerializer(serializers.Serializer):
    count = serializers.IntegerField()
    next = serializers.CharField(allow_null=True)
    previous = serializers.CharField(allow_null=True)
    results = WebhookDeliverySerializer(many=True)


# ----------------------------------------------------------------------------- usage (dashboard)


class UsagePointSerializer(serializers.Serializer):
    date = serializers.DateField()
    requests = serializers.IntegerField()
    # "errors" shadows Serializer.errors in the stubs; the metaclass moves fields off the class.
    errors = serializers.IntegerField(  # type: ignore[assignment]
        help_text="4xx and 5xx responses, 429s included"
    )
    throttled = serializers.IntegerField(help_text="429 responses")


class UsageTotalsSerializer(serializers.Serializer):
    requests = serializers.IntegerField()
    errors = serializers.IntegerField()  # type: ignore[assignment]
    throttled = serializers.IntegerField()


class UsageKeySerializer(serializers.Serializer):
    id = serializers.IntegerField()
    name = serializers.CharField()
    prefix = serializers.CharField()
    level = serializers.ChoiceField(choices=ApiKeyLevel.choices)
    is_active = serializers.BooleanField()
    series = UsagePointSerializer(many=True)
    totals = UsageTotalsSerializer()


class UsageReportSerializer(serializers.Serializer):
    start = serializers.DateField()
    end = serializers.DateField()
    total = UsagePointSerializer(many=True, help_text="Every key, one point per day")
    totals = UsageTotalsSerializer()
    keys = UsageKeySerializer(many=True, help_text="Keys with any use in the period")


# ----------------------------------------------------------------------------- webhooks (public)


class ApiWebhookSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    url = serializers.CharField()
    events = serializers.ListField(child=serializers.ChoiceField(choices=EVENT_CHOICES))
    description = serializers.CharField()
    active = serializers.BooleanField(help_text="False when switched off or auto-disabled")
    createdAt = serializers.DateTimeField(source="created_at")


class ApiCreateWebhookSerializer(CreateWebhookSerializer):
    pass


class ApiCreatedWebhookSerializer(ApiWebhookSerializer):
    secret = serializers.CharField(help_text="whsec_... Shown once. Verify signatures with it.")


class ApiDeletedSerializer(serializers.Serializer):
    count = serializers.IntegerField()
