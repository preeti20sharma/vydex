"""Dashboard billing endpoints under /api/app/billing/ (Manage billing: Owner, Admin, Billing),
the staff-only "mark paid" endpoint, and the provider webhook at /api/billing/webhook/."""

from __future__ import annotations

from datetime import timedelta
from typing import Any, cast

from django.db.models import Prefetch
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from django.template.loader import render_to_string
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_exempt
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, OpenApiResponse, extend_schema
from rest_framework import status
from rest_framework.permissions import AllowAny, BasePermission, IsAdminUser, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import Organization, User
from apps.core.exceptions import ServiceError
from apps.core.permissions import HasActiveOrganization, requires
from apps.core.roles import Capability

from . import dashboard, metering, services
from .models import Invoice, InvoiceLine, Payment, UsageDaily
from .providers import ProviderError, get_provider
from .serializers import (
    BillingSummarySerializer,
    CatalogSerializer,
    InvoiceDetailSerializer,
    InvoiceSerializer,
    MarkPaidSerializer,
    OrderRequestSerializer,
    OrderResultSerializer,
    PaymentMethodsSerializer,
    QuoteSerializer,
    TransactionSerializer,
    UsageDaySerializer,
)

MANAGE: list[type[BasePermission]] = [
    IsAuthenticated,
    HasActiveOrganization,
    requires(Capability.MANAGE_BILLING),
]
TAGS = ["billing"]


def _org(request: Request) -> Organization:
    return cast(Organization, request.organization)  # type: ignore[attr-defined]


def _invoices() -> Any:
    return Invoice.objects.select_related("order").prefetch_related(
        Prefetch("lines", queryset=InvoiceLine.objects.order_by("id")), "payments"
    )


def _invoice(pk: int) -> Invoice:
    return cast(Invoice, get_object_or_404(_invoices(), pk=pk))


class CatalogView(APIView):
    permission_classes = MANAGE

    @extend_schema(
        tags=TAGS,
        summary="Plans, periods, top-up packs and the payment provider",
        responses=CatalogSerializer,
    )
    def get(self, request: Request) -> Response:
        return Response(CatalogSerializer(dashboard.catalog_for(_org(request))).data)


class SummaryView(APIView):
    permission_classes = MANAGE

    @extend_schema(
        tags=TAGS,
        summary="Current subscriptions with meters and overage estimate",
        description="Overage is an estimate at the plan's rates and is never charged "
        "automatically.",
        responses=BillingSummarySerializer,
    )
    def get(self, request: Request) -> Response:
        return Response(BillingSummarySerializer(dashboard.summary_for(_org(request))).data)


class UsageHistoryView(APIView):
    permission_classes = MANAGE

    @extend_schema(
        tags=TAGS,
        summary="Metered usage per UTC day",
        parameters=[OpenApiParameter("days", int, description="1 to 366, default 60")],
        responses=UsageDaySerializer(many=True),
    )
    def get(self, request: Request) -> Response:
        try:
            days = min(366, max(1, int(request.query_params.get("days", 60))))
        except ValueError:
            days = 60
        since = metering.utc_today() - timedelta(days=days - 1)
        rows = UsageDaily.objects.filter(date__gte=since).order_by("date")
        return Response(UsageDaySerializer(rows, many=True).data)


def _quote_payload(org: Organization, data: dict[str, Any]) -> dict[str, Any]:
    q = services.quote(org, data)
    label, _rate, tax = services.tax_for(org, q.subtotal)
    return {
        "kind": q.kind,
        "action": q.action,
        "catalog": q.catalog,
        "plan_id": q.plan_id,
        "plan_name": q.plan_name,
        "period": q.period,
        "pack_id": q.pack_id,
        "currency": q.currency,
        "summary": q.summary,
        "lines": [
            {
                "kind": line.kind,
                "description": line.description,
                "quantity": line.quantity,
                "unit_price": line.unit_price,
                "amount": line.amount,
            }
            for line in q.lines
        ],
        "subtotal": q.subtotal,
        "tax_label": label,
        "tax": tax,
        "total": q.subtotal + tax,
    }


class QuoteView(APIView):
    permission_classes = MANAGE

    @extend_schema(
        tags=TAGS,
        summary="Price an order without placing it",
        description="Shows whether it is a new plan, a renewal or a plan change, and the credit "
        "for unused time on a plan change.",
        request=OrderRequestSerializer,
        responses=QuoteSerializer,
    )
    def post(self, request: Request) -> Response:
        serializer = OrderRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        return Response(
            QuoteSerializer(_quote_payload(_org(request), dict(serializer.validated_data))).data
        )


class OrdersView(APIView):
    permission_classes = MANAGE

    @extend_schema(
        tags=TAGS,
        summary="Buy a plan or a top-up pack",
        description="Raises an invoice and hands it to the payment provider. With the manual "
        "provider the invoice waits for payment (`checkout.status: awaiting_payment`, with "
        "instructions); paying it activates the order.",
        request=OrderRequestSerializer,
        responses={201: OrderResultSerializer},
    )
    def post(self, request: Request) -> Response:
        serializer = OrderRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        result = services.create_order(
            _org(request), cast(User, request.user), dict(serializer.validated_data), request
        )
        invoice = _invoice(result.invoice.pk)
        data = {
            "order": result.order,
            "invoice": invoice,
            "checkout": {
                "status": result.checkout_status,
                "instructions": result.instructions,
                "redirect_url": result.redirect_url,
            },
        }
        return Response(OrderResultSerializer(data).data, status=status.HTTP_201_CREATED)


class InvoicesView(APIView):
    permission_classes = MANAGE

    @extend_schema(
        tags=TAGS, summary="Invoices, newest first", responses=InvoiceSerializer(many=True)
    )
    def get(self, request: Request) -> Response:
        rows = _invoices().exclude(status=Invoice.Status.DRAFT)[:200]
        return Response(InvoiceSerializer(rows, many=True).data)


class InvoiceView(APIView):
    permission_classes = MANAGE

    @extend_schema(tags=TAGS, summary="One invoice", responses=InvoiceDetailSerializer)
    def get(self, request: Request, pk: int) -> Response:
        return Response(InvoiceDetailSerializer(_invoice(pk)).data)


class CancelInvoiceView(APIView):
    permission_classes = MANAGE

    @extend_schema(
        tags=TAGS,
        summary="Cancel an unpaid invoice and its order",
        request=None,
        responses=InvoiceDetailSerializer,
    )
    def post(self, request: Request, pk: int) -> Response:
        services.void_invoice(_invoice(pk), cast(User, request.user), request)
        return Response(InvoiceDetailSerializer(_invoice(pk)).data)


class ConfirmInvoiceView(APIView):
    permission_classes = MANAGE

    @extend_schema(
        tags=TAGS,
        summary="Ask the payment provider whether an invoice is paid",
        description="For providers with a hosted checkout: call it when the customer returns. "
        "The manual provider never reports anything here; staff confirm bank transfers.",
        request=None,
        responses=InvoiceDetailSerializer,
    )
    def post(self, request: Request, pk: int) -> Response:
        invoice = _invoice(pk)
        if invoice.status == Invoice.Status.OPEN:
            event = get_provider(invoice.provider or None).confirm(invoice)
            if event is not None:
                services.apply_event(event)
        return Response(InvoiceDetailSerializer(_invoice(pk)).data)


class InvoicePrintView(APIView):
    permission_classes = MANAGE

    @extend_schema(
        tags=TAGS,
        summary="Printable invoice (HTML)",
        description="A standalone page with print styles; use the browser's Print or Save as PDF.",
        responses={(200, "text/html"): OpenApiResponse(OpenApiTypes.STR)},
    )
    def get(self, request: Request, pk: int) -> HttpResponse:
        from django.conf import settings

        invoice = _invoice(pk)
        html = render_to_string(
            "billing/invoice.html",
            {
                "invoice": invoice,
                "lines": list(invoice.lines.all()),
                "payments": list(invoice.payments.all()),
                "instructions": InvoiceDetailSerializer(invoice).data["instructions"],
                "brand": settings.BRAND_INFO,
                "seller_lines": settings.BILLING_SELLER_ADDRESS,
            },
        )
        return HttpResponse(html, content_type="text/html; charset=utf-8")


class TransactionsView(APIView):
    permission_classes = MANAGE

    @extend_schema(
        tags=TAGS,
        summary="Payments and refunds, newest first",
        responses=TransactionSerializer(many=True),
    )
    def get(self, request: Request) -> Response:
        rows = Payment.objects.select_related("invoice").prefetch_related("invoice__lines")[:200]
        return Response(TransactionSerializer(rows, many=True).data)


class PaymentMethodsView(APIView):
    permission_classes = MANAGE

    @extend_schema(
        tags=TAGS,
        summary="How this organization can pay",
        description="As the payment provider reports it. Card details are never stored here.",
        responses=PaymentMethodsSerializer,
    )
    def get(self, request: Request) -> Response:
        provider = get_provider()
        methods = [
            {
                "kind": m.kind,
                "label": m.label,
                "details": [{"label": k, "value": v} for k, v in m.details],
                "instructions": m.instructions,
                "is_default": m.is_default,
            }
            for m in provider.payment_methods(_org(request))
        ]
        data = {
            "provider": dashboard.provider_info(),
            "methods": methods,
            "note": "We never store card numbers. Overage is never charged automatically: you "
            "only pay invoices for orders you place.",
        }
        return Response(PaymentMethodsSerializer(data).data)


class StaffMarkPaidView(APIView):
    """Staff (Django ``is_staff``) confirm a manual payment. Works across organizations."""

    permission_classes = [IsAuthenticated, IsAdminUser]

    @extend_schema(
        tags=["billing-staff"],
        summary="Mark an invoice paid (staff)",
        description="Records the payment and activates the order. Idempotent.",
        request=MarkPaidSerializer,
        responses=InvoiceDetailSerializer,
    )
    def post(self, request: Request, pk: int) -> Response:
        serializer = MarkPaidSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        invoice = get_object_or_404(Invoice.unscoped, pk=pk)
        services.mark_paid(
            invoice,
            provider=invoice.provider or "manual",
            reference=serializer.validated_data.get("reference", ""),
            method="Bank transfer",
            actor=cast(User, request.user),
            note=serializer.validated_data.get("note", ""),
        )
        invoice = (
            Invoice.unscoped.select_related("order")
            .prefetch_related("lines", "payments")
            .get(pk=pk)
        )
        return Response(InvoiceDetailSerializer(invoice).data)


@method_decorator(csrf_exempt, name="dispatch")
class WebhookView(APIView):
    """Payment provider callbacks. The provider verifies its own signature."""

    authentication_classes = []
    permission_classes = [AllowAny]

    @extend_schema(
        tags=["billing-staff"],
        summary="Payment provider webhook",
        request=OpenApiTypes.OBJECT,
        responses={200: OpenApiTypes.OBJECT},
    )
    def post(self, request: Request) -> Response:
        try:
            event = get_provider().parse_webhook(request._request)
        except ProviderError as exc:
            raise ServiceError(exc.code, exc.message, exc.status) from exc
        if event is None:
            raise ServiceError(
                "webhooks_not_supported", "This payment provider does not use webhooks.", 404
            )
        invoice = services.apply_event(event)
        if invoice is None:
            raise ServiceError("invoice_not_found", "No invoice with that number.", 404)
        return Response({"received": True, "invoice": invoice.number, "status": invoice.status})
