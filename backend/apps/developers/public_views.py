"""Public REST API v1: webhooks (``/v1/hooks``)."""

from __future__ import annotations

from typing import cast

from drf_spectacular.utils import OpenApiExample, OpenApiParameter
from rest_framework import status
from rest_framework.request import Request
from rest_framework.response import Response

from apps.accounts.models import Organization
from apps.core.exceptions import ServiceError

from . import webhooks
from .models import Webhook
from .public import EDITOR, VIEWER, PublicApiView, public_schema
from .serializers import (
    ApiCreatedWebhookSerializer,
    ApiCreateWebhookSerializer,
    ApiDeletedSerializer,
    ApiWebhookSerializer,
)

SIGNING_NOTE = (
    "Each delivery is a JSON `POST` of `{hookId, event, time, payload}` signed with the "
    "Standard Webhooks scheme: headers `webhook-id`, `webhook-timestamp` and "
    '`webhook-signature: v1,<base64 HMAC-SHA256 of "{id}.{timestamp}.{body}">`, keyed with the '
    "base64-decoded part of the secret after `whsec_`. Answer 2xx within 10 seconds; anything "
    "else is retried with exponential backoff for 24 hours. Redirects are not followed."
)


class HooksView(PublicApiView):
    levels = {"GET": VIEWER, "POST": EDITOR, "DELETE": EDITOR}
    idempotent_methods = frozenset({"POST"})

    @public_schema(
        tag="Webhooks",
        summary="List webhooks",
        level=VIEWER,
        operation_id="list_hooks",
        responses=ApiWebhookSerializer(many=True),
    )
    def get(self, request: Request) -> Response:
        return Response(ApiWebhookSerializer(Webhook.objects.all(), many=True).data)

    @public_schema(
        tag="Webhooks",
        summary="Create a webhook",
        level=EDITOR,
        operation_id="create_hook",
        request=ApiCreateWebhookSerializer,
        responses={201: ApiCreatedWebhookSerializer},
        errors=[400, 409],
        idempotent=True,
        description=(
            "The URL must be https and reach a public address. The response carries the signing "
            f"secret, shown only once. {SIGNING_NOTE}"
        ),
        examples=[
            OpenApiExample(
                "Request",
                value={
                    "url": "https://example.com/webhooks/video",
                    "events": ["video:ready", "video:error"],
                    "description": "LMS sync",
                },
                request_only=True,
            ),
            OpenApiExample(
                "Delivery body (video:ready)",
                value={
                    "hookId": 7,
                    "event": "video:ready",
                    "time": 1767225600,
                    "payload": webhooks.SAMPLE_VIDEO,
                },
                response_only=True,
                status_codes=["201"],
                description="What your endpoint receives, not what this call returns.",
            ),
        ],
    )
    def post(self, request: Request) -> Response:
        serializer = ApiCreateWebhookSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        d = serializer.validated_data
        try:
            hook, secret = webhooks.create_webhook(
                cast(Organization, request.organization),  # type: ignore[attr-defined]
                url=d["url"],
                events=d["events"],
                description=d.get("description", ""),
                request=request,
                via="api",
            )
        except webhooks.WebhookError as exc:
            raise ServiceError(exc.code, exc.message, exc.status) from exc
        body = {**ApiWebhookSerializer(hook).data, "secret": secret}
        return Response(body, status=status.HTTP_201_CREATED)

    @public_schema(
        tag="Webhooks",
        summary="Delete a webhook",
        level=EDITOR,
        operation_id="delete_hook",
        responses=ApiDeletedSerializer,
        errors=[400, 404],
        parameters=[OpenApiParameter("id", int, required=True, description="Webhook id")],
        description="Stops deliveries at once, including retries still pending.",
    )
    def delete(self, request: Request) -> Response:
        raw = request.query_params.get("id", "")
        if not raw.isdigit():
            raise ServiceError("invalid_id", "Give the webhook id in ?id=.")
        hook = Webhook.objects.filter(pk=int(raw)).first()
        if hook is None:
            raise ServiceError("webhook_not_found", "No webhook with this id.", 404)
        webhooks.delete_webhook(hook, request=request, via="api")
        return Response({"count": 1})
