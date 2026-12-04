"""Dashboard support endpoints under /api/app/support/: tickets and the Support page's settings.
Every member of the organization can open tickets and see the organization's tickets."""

from __future__ import annotations

from typing import Any, cast

from django.conf import settings
from django.db.models import Count, Prefetch, Q
from django.shortcuts import get_object_or_404
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import status
from rest_framework.permissions import BasePermission, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import Organization, User
from apps.core.permissions import HasActiveOrganization

from . import services
from .models import Ticket, TicketMessage
from .serializers import (
    CreateTicketSerializer,
    SupportInfoSerializer,
    TicketDetailSerializer,
    TicketReplySerializer,
    TicketSerializer,
)

MEMBER: list[type[BasePermission]] = [IsAuthenticated, HasActiveOrganization]
TAGS = ["support"]


def _org(request: Request) -> Organization:
    return cast(Organization, request.organization)  # type: ignore[attr-defined]


def _tickets() -> Any:
    return Ticket.objects.select_related("requester").annotate(
        replies=Count("messages", filter=Q(messages__is_staff=True))
    )


def _ticket(pk: int) -> Ticket:
    return cast(
        Ticket,
        get_object_or_404(
            _tickets().prefetch_related(
                Prefetch("messages", queryset=TicketMessage.objects.select_related("author"))
            ),
            pk=pk,
        ),
    )


class SupportInfoView(APIView):
    permission_classes = MEMBER

    @extend_schema(
        tags=TAGS, summary="Support contacts and demo booking", responses=SupportInfoSerializer
    )
    def get(self, request: Request) -> Response:
        data = {
            "support_email": settings.BRAND_INFO["supportEmail"],
            "demo_calendar_url": settings.DEMO_CALENDAR_URL,
            "contact_url": f"{settings.SITE_URL.rstrip('/')}/contact/",
            "categories": [{"value": v, "label": label} for v, label in Ticket.Category.choices],
            "priorities": [{"value": v, "label": label} for v, label in Ticket.Priority.choices],
        }
        return Response(SupportInfoSerializer(data).data)


class TicketsView(APIView):
    permission_classes = MEMBER

    @extend_schema(
        tags=TAGS,
        summary="The organization's tickets, most recent activity first",
        parameters=[
            OpenApiParameter("status", str, enum=["open", "answered", "resolved"], required=False)
        ],
        responses=TicketSerializer(many=True),
    )
    def get(self, request: Request) -> Response:
        rows = _tickets()
        wanted = request.query_params.get("status")
        if wanted in Ticket.Status.values:
            rows = rows.filter(status=wanted)
        return Response(TicketSerializer(rows[:200], many=True).data)

    @extend_schema(
        tags=TAGS,
        summary="Open a ticket",
        description="Emails the support team, and a receipt to you.",
        request=CreateTicketSerializer,
        responses={201: TicketDetailSerializer},
    )
    def post(self, request: Request) -> Response:
        serializer = CreateTicketSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        ticket = services.open_ticket(
            _org(request), cast(User, request.user), dict(serializer.validated_data)
        )
        return Response(
            TicketDetailSerializer(_ticket(ticket.pk)).data, status=status.HTTP_201_CREATED
        )


class TicketView(APIView):
    permission_classes = MEMBER

    @extend_schema(
        tags=TAGS, summary="A ticket with its conversation", responses=TicketDetailSerializer
    )
    def get(self, request: Request, pk: int) -> Response:
        return Response(TicketDetailSerializer(_ticket(pk)).data)


class TicketReplyView(APIView):
    permission_classes = MEMBER

    @extend_schema(
        tags=TAGS,
        summary="Reply to a ticket",
        description="Reopens a resolved ticket and emails the support team.",
        request=TicketReplySerializer,
        responses={201: TicketDetailSerializer},
    )
    def post(self, request: Request, pk: int) -> Response:
        ticket = _ticket(pk)
        serializer = TicketReplySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        services.reply(ticket, cast(User, request.user), serializer.validated_data["message"])
        return Response(TicketDetailSerializer(_ticket(pk)).data, status=status.HTTP_201_CREATED)


class ResolveTicketView(APIView):
    permission_classes = MEMBER

    @extend_schema(
        tags=TAGS, summary="Mark a ticket resolved", request=None, responses=TicketDetailSerializer
    )
    def post(self, request: Request, pk: int) -> Response:
        services.resolve(_ticket(pk))
        return Response(TicketDetailSerializer(_ticket(pk)).data)
