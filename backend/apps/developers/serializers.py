from __future__ import annotations

from rest_framework import serializers

from apps.developers.models import ApiKey, ApiKeyLevel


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
