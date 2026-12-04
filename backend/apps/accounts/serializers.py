from __future__ import annotations

from typing import Any

from rest_framework import serializers

from apps.billing.models import Subscription
from apps.core.roles import ROLE_CAPABILITIES, Role

from .models import DataExport, Invitation, Membership, Organization, User


class UserSerializer(serializers.ModelSerializer[User]):
    name = serializers.CharField(source="display_name", read_only=True)

    class Meta:
        model = User
        fields = ("id", "email", "full_name", "name")
        read_only_fields = fields


class MembershipSerializer(serializers.ModelSerializer[Membership]):
    """One organization in the switcher, with the user's role in it."""

    id = serializers.UUIDField(source="organization.id", read_only=True)
    name = serializers.CharField(source="organization.name", read_only=True)
    slug = serializers.CharField(source="organization.slug", read_only=True)

    class Meta:
        model = Membership
        fields = ("id", "name", "slug", "role")
        read_only_fields = fields


class SubscriptionSerializer(serializers.ModelSerializer[Subscription]):
    is_trial = serializers.SerializerMethodField()
    is_current = serializers.BooleanField(read_only=True)
    days_left = serializers.SerializerMethodField()

    class Meta:
        model = Subscription
        fields = (
            "kind",
            "plan_id",
            "status",
            "is_trial",
            "is_current",
            "starts_at",
            "expires_at",
            "days_left",
            "bandwidth_gb",
            "storage_gb",
            "max_videos",
            "seats",
            "excluded_features",
        )
        read_only_fields = fields

    def get_is_trial(self, obj: Subscription) -> bool:
        return obj.status == Subscription.Status.TRIALING or obj.plan_id == "trial"

    def get_days_left(self, obj: Subscription) -> int:
        return obj.days_left()


class UsageWarningFlagSerializer(serializers.Serializer[Any]):
    """A usage warning raised this month (80 % or 100 %), for the dashboard banner."""

    metric = serializers.CharField()
    threshold = serializers.IntegerField()
    level = serializers.CharField()
    message = serializers.CharField()


class UsageSerializer(serializers.Serializer[Any]):
    """Storage (sources plus every output, trash included), videos outside the trash, and this
    month's metered bandwidth. Limits include top-up packs in force."""

    storage_bytes = serializers.IntegerField()
    videos = serializers.IntegerField()
    bandwidth_bytes = serializers.IntegerField(help_text="This month of the plan, so far.")
    bandwidth_limit_bytes = serializers.IntegerField()
    storage_limit_bytes = serializers.IntegerField()
    period_end = serializers.DateField(
        allow_null=True, help_text="When the bandwidth month resets (first day of the next)."
    )
    warnings = UsageWarningFlagSerializer(many=True)


class ActiveContextSerializer(serializers.Serializer[Any]):
    """What the dashboard needs about the active organization to draw itself."""

    organization = MembershipSerializer()
    capabilities = serializers.ListField(child=serializers.CharField())
    subscription = SubscriptionSerializer(allow_null=True)
    usage = UsageSerializer()


class MeSerializer(serializers.Serializer[Any]):
    user = UserSerializer()
    organizations = MembershipSerializer(many=True)
    active_organization = serializers.UUIDField(allow_null=True)
    active = ActiveContextSerializer(allow_null=True)


class SetActiveOrganizationSerializer(serializers.Serializer[Any]):
    organization_id = serializers.UUIDField()


class OrganizationSerializer(serializers.ModelSerializer[Organization]):
    class Meta:
        model = Organization
        fields = ("id", "name", "slug", "created_at")
        read_only_fields = ("id", "slug", "created_at")

    def validate_name(self, value: str) -> str:
        value = value.strip()
        if len(value) < 2:
            raise serializers.ValidationError("Use at least 2 characters.")
        return value


class CreateOrganizationSerializer(serializers.Serializer[Any]):
    name = serializers.CharField(max_length=120, min_length=2, trim_whitespace=True)


# ----------------------------------------------------------------------------- team


class MemberSerializer(serializers.ModelSerializer[Membership]):
    email = serializers.EmailField(source="user.email", read_only=True)
    name = serializers.CharField(source="user.display_name", read_only=True)
    active_from = serializers.DateTimeField(source="created_at", read_only=True)
    is_you = serializers.SerializerMethodField()

    class Meta:
        model = Membership
        fields = ("id", "email", "name", "role", "active_from", "is_you")
        read_only_fields = fields  # role changes go through RoleSerializer

    def get_is_you(self, obj: Membership) -> bool:
        request = self.context.get("request")
        return bool(request and obj.user_id == request.user.pk)


class RoleSerializer(serializers.Serializer[Any]):
    role = serializers.ChoiceField(choices=Role.choices)


class InvitationSerializer(serializers.ModelSerializer[Invitation]):
    status = serializers.CharField(read_only=True)
    invited_by = serializers.CharField(
        source="invited_by.display_name", read_only=True, default=None
    )

    class Meta:
        model = Invitation
        fields = ("id", "email", "role", "status", "invited_by", "created_at", "expires_at")
        read_only_fields = fields  # invitations are created with CreateInvitationSerializer


class CreateInvitationSerializer(serializers.Serializer[Any]):
    email = serializers.EmailField()
    role = serializers.ChoiceField(choices=Role.choices, default=Role.UPLOADER)


class TeamSerializer(serializers.Serializer[Any]):
    members = MemberSerializer(many=True)
    invitations = InvitationSerializer(many=True)
    seats_used = serializers.IntegerField()
    seat_limit = serializers.IntegerField(allow_null=True)
    roles = serializers.ListField(child=serializers.DictField())


class InvitationPreviewSerializer(serializers.Serializer[Any]):
    organization = serializers.CharField()
    email = serializers.EmailField()
    role = serializers.CharField()
    invited_by = serializers.CharField(allow_null=True)
    status = serializers.CharField()
    expires_at = serializers.DateTimeField()


def role_catalog() -> list[dict[str, Any]]:
    """Roles with their capabilities, so the Team page can explain each one."""
    return [
        {"value": r.value, "label": r.label, "capabilities": sorted(ROLE_CAPABILITIES[r])}
        for r in Role
    ]


class DataExportSerializer(serializers.ModelSerializer[DataExport]):
    requested_by = serializers.SerializerMethodField()

    class Meta:
        model = DataExport
        fields = (
            "id",
            "status",
            "size",
            "error",
            "requested_by",
            "created_at",
            "completed_at",
            "expires_at",
        )
        read_only_fields = fields

    def get_requested_by(self, obj: DataExport) -> str | None:
        return obj.requested_by.email if obj.requested_by else None


class DeleteOrganizationSerializer(serializers.Serializer):
    confirm = serializers.CharField(help_text="The organization's name, typed again.")
