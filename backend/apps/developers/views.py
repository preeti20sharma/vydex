"""Dashboard endpoints for API keys (/api/app/developers/keys/)."""

from __future__ import annotations

from typing import cast

from django.shortcuts import get_object_or_404
from drf_spectacular.utils import extend_schema
from rest_framework import status
from rest_framework.permissions import BasePermission, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import Organization, User
from apps.core.exceptions import ServiceError
from apps.core.permissions import HasActiveOrganization, requires
from apps.core.roles import Capability
from apps.developers import services
from apps.developers.models import ApiKey
from apps.developers.serializers import (
    ApiKeySerializer,
    CreateApiKeySerializer,
    CreatedApiKeySerializer,
)

MANAGE: list[type[BasePermission]] = [
    IsAuthenticated,
    HasActiveOrganization,
    requires(Capability.MANAGE_DEVELOPERS),
]


class ApiKeysView(APIView):
    permission_classes = MANAGE

    @extend_schema(responses=ApiKeySerializer(many=True))
    def get(self, request: Request) -> Response:
        return Response(
            ApiKeySerializer(ApiKey.objects.select_related("created_by"), many=True).data
        )

    @extend_schema(request=CreateApiKeySerializer, responses={201: CreatedApiKeySerializer})
    def post(self, request: Request) -> Response:
        serializer = CreateApiKeySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            created = services.create_key(
                cast(Organization, request.organization),  # type: ignore[attr-defined]
                serializer.validated_data["name"],
                serializer.validated_data["level"],
                cast(User, request.user),
                request,
            )
        except services.KeyLimitError as exc:
            raise ServiceError("key_limit", str(exc), 409) from exc
        body = CreatedApiKeySerializer({"key": created.key, "secret": created.secret}).data
        return Response(body, status=status.HTTP_201_CREATED)


class ApiKeyView(APIView):
    permission_classes = MANAGE

    @extend_schema(responses={204: None})
    def delete(self, request: Request, pk: int) -> Response:
        key = get_object_or_404(ApiKey.objects.all(), pk=pk)
        services.revoke_key(key, cast(User, request.user), request)
        return Response(status=status.HTTP_204_NO_CONTENT)
