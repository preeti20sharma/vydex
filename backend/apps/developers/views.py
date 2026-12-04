"""Dashboard endpoints under /api/app/developers/: API keys, webhooks and their deliveries, API usage."""

from __future__ import annotations

from typing import cast

from django.shortcuts import get_object_or_404
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import status
from rest_framework.permissions import BasePermission, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import Organization, User
from apps.core.exceptions import ServiceError
from apps.core.pagination import DefaultPagination
from apps.core.permissions import HasActiveOrganization, requires
from apps.core.roles import Capability
from apps.developers import services, usage, webhooks
from apps.developers.models import ApiKey, DeliveryStatus, Webhook, WebhookDelivery
from apps.developers.serializers import (
    ApiKeySerializer,
    CreateApiKeySerializer,
    CreatedApiKeySerializer,
    CreatedWebhookSerializer,
    CreateWebhookSerializer,
    RotatedSecretSerializer,
    TestWebhookSerializer,
    UpdateWebhookSerializer,
    UsageReportSerializer,
    WebhookDeliveryDetailSerializer,
    WebhookDeliveryPageSerializer,
    WebhookDeliverySerializer,
    WebhookEventSerializer,
    WebhookSerializer,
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


# ----------------------------------------------------------------------------- webhooks


def _webhook(pk: int) -> Webhook:
    hook = Webhook.objects.filter(pk=pk).first()
    if hook is None:
        raise ServiceError("webhook_not_found", "No webhook with this id.", 404)
    return hook


def _delivery(pk: int) -> WebhookDelivery:
    delivery = WebhookDelivery.objects.select_related("webhook").filter(pk=pk).first()
    if delivery is None:
        raise ServiceError("delivery_not_found", "No delivery with this id.", 404)
    return delivery


def _hook_error(exc: webhooks.WebhookError) -> ServiceError:
    return ServiceError(exc.code, exc.message, exc.status)


class WebhookEventsView(APIView):
    permission_classes = MANAGE

    @extend_schema(responses=WebhookEventSerializer(many=True))
    def get(self, request: Request) -> Response:
        return Response([{"name": k, "description": v} for k, v in webhooks.EVENTS.items()])


class WebhooksView(APIView):
    permission_classes = MANAGE

    @extend_schema(responses=WebhookSerializer(many=True))
    def get(self, request: Request) -> Response:
        hooks = Webhook.objects.select_related("created_by")
        return Response(WebhookSerializer(hooks, many=True).data)

    @extend_schema(request=CreateWebhookSerializer, responses={201: CreatedWebhookSerializer})
    def post(self, request: Request) -> Response:
        serializer = CreateWebhookSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        d = serializer.validated_data
        try:
            hook, secret = webhooks.create_webhook(
                cast(Organization, request.organization),  # type: ignore[attr-defined]
                url=d["url"],
                events=d["events"],
                description=d.get("description", ""),
                user=cast(User, request.user),
                request=request,
            )
        except webhooks.WebhookError as exc:
            raise _hook_error(exc) from exc
        body = CreatedWebhookSerializer({"webhook": hook, "secret": secret}).data
        return Response(body, status=status.HTTP_201_CREATED)


class WebhookView(APIView):
    permission_classes = MANAGE

    @extend_schema(responses=WebhookSerializer)
    def get(self, request: Request, pk: int) -> Response:
        return Response(WebhookSerializer(_webhook(pk)).data)

    @extend_schema(request=UpdateWebhookSerializer, responses=WebhookSerializer)
    def patch(self, request: Request, pk: int) -> Response:
        hook = _webhook(pk)
        serializer = UpdateWebhookSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            hook = webhooks.update_webhook(
                hook, dict(serializer.validated_data), cast(User, request.user), request
            )
        except webhooks.WebhookError as exc:
            raise _hook_error(exc) from exc
        return Response(WebhookSerializer(hook).data)

    @extend_schema(request=None, responses={204: None})
    def delete(self, request: Request, pk: int) -> Response:
        webhooks.delete_webhook(_webhook(pk), cast(User, request.user), request)
        return Response(status=status.HTTP_204_NO_CONTENT)


class RotateWebhookSecretView(APIView):
    permission_classes = MANAGE

    @extend_schema(request=None, responses=RotatedSecretSerializer)
    def post(self, request: Request, pk: int) -> Response:
        hook = _webhook(pk)
        secret = webhooks.rotate_secret(hook, cast(User, request.user), request)
        return Response(
            {"secret": secret, "previous_secret_expires_at": hook.previous_secret_expires_at}
        )


class TestWebhookView(APIView):
    permission_classes = MANAGE

    @extend_schema(
        request=TestWebhookSerializer,
        responses=WebhookDeliveryDetailSerializer,
        description="Send a sample event now and wait for the answer (up to 10 s). Not retried.",
    )
    def post(self, request: Request, pk: int) -> Response:
        hook = _webhook(pk)
        serializer = TestWebhookSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        delivery = webhooks.send_test(hook, serializer.validated_data["event"])
        return Response(WebhookDeliveryDetailSerializer(delivery).data)


class WebhookDeliveriesView(APIView):
    permission_classes = MANAGE

    @extend_schema(
        parameters=[
            OpenApiParameter("webhook", int, description="Only this endpoint's deliveries"),
            OpenApiParameter("status", str, enum=[s.value for s in DeliveryStatus]),
            OpenApiParameter("event", str, enum=list(webhooks.EVENTS)),
            OpenApiParameter("page", int),
            OpenApiParameter("limit", int),
        ],
        responses=WebhookDeliveryPageSerializer,
        operation_id="developers_webhook_deliveries_list",
    )
    def get(self, request: Request) -> Response:
        params = request.query_params
        qs = WebhookDelivery.objects.select_related("webhook").order_by("-created_at", "-pk")
        if (hook := params.get("webhook", "")).isdigit():
            qs = qs.filter(webhook_id=int(hook))
        if value := params.get("status"):
            qs = qs.filter(status=value)
        if value := params.get("event"):
            qs = qs.filter(event=value)
        paginator = DefaultPagination()
        page = paginator.paginate_queryset(qs, request, view=self)
        return paginator.get_paginated_response(WebhookDeliverySerializer(page, many=True).data)


class WebhookDeliveryView(APIView):
    permission_classes = MANAGE

    @extend_schema(responses=WebhookDeliveryDetailSerializer)
    def get(self, request: Request, pk: int) -> Response:
        return Response(WebhookDeliveryDetailSerializer(_delivery(pk)).data)


class RetryDeliveryView(APIView):
    permission_classes = MANAGE

    @extend_schema(
        request=None,
        responses=WebhookDeliveryDetailSerializer,
        description="Try a failed or pending delivery again now, with the same webhook-id.",
    )
    def post(self, request: Request, pk: int) -> Response:
        try:
            delivery = webhooks.retry_delivery(_delivery(pk))
        except webhooks.WebhookError as exc:
            raise _hook_error(exc) from exc
        return Response(WebhookDeliveryDetailSerializer(delivery).data)


class ReplayDeliveryView(APIView):
    permission_classes = MANAGE

    @extend_schema(
        request=None,
        responses={201: WebhookDeliveryDetailSerializer},
        description="Send the same body again as a new message (new webhook-id).",
    )
    def post(self, request: Request, pk: int) -> Response:
        delivery = webhooks.replay_delivery(_delivery(pk))
        return Response(
            WebhookDeliveryDetailSerializer(delivery).data, status=status.HTTP_201_CREATED
        )


# ----------------------------------------------------------------------------- usage


class ApiUsageView(APIView):
    permission_classes = MANAGE

    @extend_schema(
        responses=UsageReportSerializer,
        description="Public API calls over the last 30 days (UTC), per key and in total.",
    )
    def get(self, request: Request) -> Response:
        return Response(UsageReportSerializer(usage.report()).data)
