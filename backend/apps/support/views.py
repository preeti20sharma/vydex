"""Public endpoints behind the marketing site's forms.

No session or CSRF (the site is static and sends no cookies), a Turnstile check on every
submission, and a tight per-IP throttle on top of the default anonymous rate.
"""

from __future__ import annotations

from typing import Any

from django.conf import settings
from django.db import models
from drf_spectacular.utils import extend_schema, inline_serializer
from rest_framework import serializers, status
from rest_framework.permissions import AllowAny
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle
from rest_framework.views import APIView

from apps.core.audit import client_ip
from apps.core.turnstile import verify_turnstile
from workers.emails import send_templated_email

from .serializers import AffiliateApplicationSerializer, ContactRequestSerializer


class SiteFormThrottle(AnonRateThrottle):
    scope = "site_form"


_created = inline_serializer("SiteFormCreated", fields={"id": serializers.IntegerField()})


class _SiteFormView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [SiteFormThrottle]
    serializer_class: type[serializers.ModelSerializer[Any]]
    email_template: str

    def extra_fields(self, request: Request) -> dict[str, Any]:
        return {"ip_address": client_ip(request)}

    def post(self, request: Request) -> Response:
        serializer = self.serializer_class(data=request.data)
        serializer.is_valid(raise_exception=True)
        # The token is only for the check below; it is not a model field.
        token = serializer.validated_data.pop("turnstileToken")
        if not verify_turnstile(token, client_ip(request)):
            return Response(
                {
                    "code": "captcha_failed",
                    "message": "The security check did not pass. Please try it again.",
                },
                status=status.HTTP_400_BAD_REQUEST,
            )
        obj: models.Model = serializer.save(**self.extra_fields(request))
        recipients = list(settings.SITE_FORM_NOTIFY_EMAILS)
        if recipients:
            send_templated_email.delay(
                self.email_template,
                recipients,
                {"item": serializer.data, "admin_path": self.admin_path(obj)},
            )
        return Response({"id": obj.pk}, status=status.HTTP_201_CREATED)

    def admin_path(self, obj: models.Model) -> str:
        meta = obj._meta
        return f"/admin/{meta.app_label}/{meta.model_name}/{obj.pk}/change/"


@extend_schema(tags=["site"], request=ContactRequestSerializer, responses={201: _created})
class ContactRequestView(_SiteFormView):
    serializer_class = ContactRequestSerializer
    email_template = "contact_request"

    def extra_fields(self, request: Request) -> dict[str, Any]:
        ua = request.META.get("HTTP_USER_AGENT", "")[:400]
        return {**super().extra_fields(request), "user_agent": ua}


@extend_schema(tags=["site"], request=AffiliateApplicationSerializer, responses={201: _created})
class AffiliateApplicationView(_SiteFormView):
    serializer_class = AffiliateApplicationSerializer
    email_template = "affiliate_application"
