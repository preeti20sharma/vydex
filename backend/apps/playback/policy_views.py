"""Security policies: the dashboard API (/api/app/policies/) and the public API (/v1/policy).

Rules and the merge into OTP requests are in ``apps.playback.policies``.
"""

from __future__ import annotations

from typing import cast

from drf_spectacular.utils import OpenApiExample, OpenApiParameter, extend_schema
from rest_framework import status
from rest_framework.permissions import BasePermission, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import Organization, User
from apps.core.exceptions import ServiceError
from apps.core.permissions import HasActiveOrganization, requires
from apps.core.roles import Capability
from apps.developers.public import EDITOR, VIEWER, PublicApiView, public_schema

from . import policies
from .models import Policy
from .serializers import (
    ApiPolicySerializer,
    ApiSavePolicySerializer,
    PolicySerializer,
    SavePolicySerializer,
)

Perms = list[type[BasePermission]]
BASE: Perms = [IsAuthenticated, HasActiveOrganization]
VIEW: Perms = [*BASE, requires(Capability.VIEW_CONTENT)]
SECURITY: Perms = [*BASE, requires(Capability.MANAGE_SECURITY)]


def _org(request: Request) -> Organization:
    return cast(Organization, request.organization)  # type: ignore[attr-defined]


def _policy(pk: int) -> Policy:
    policy = Policy.objects.filter(pk=pk).first()
    if policy is None:
        raise ServiceError("policy_not_found", "No policy with this id.", 404)
    return policy


def _read_or_write(view: APIView) -> list[BasePermission]:
    chosen = VIEW if view.request.method in ("GET", "HEAD", "OPTIONS") else SECURITY
    return [p() for p in chosen]


# ============================================================================= dashboard


class PoliciesView(APIView):
    def get_permissions(self) -> list[BasePermission]:
        return _read_or_write(self)

    @extend_schema(responses=PolicySerializer(many=True))
    def get(self, request: Request) -> Response:
        return Response(PolicySerializer(Policy.objects.all(), many=True).data)

    @extend_schema(request=SavePolicySerializer, responses={201: PolicySerializer})
    def post(self, request: Request) -> Response:
        serializer = SavePolicySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        policy = policies.save_policy(
            _org(request),
            None,
            serializer.service_data(),
            user=cast(User, request.user),
            request=request,
        )
        return Response(PolicySerializer(policy).data, status=status.HTTP_201_CREATED)


class PolicyView(APIView):
    def get_permissions(self) -> list[BasePermission]:
        return _read_or_write(self)

    @extend_schema(responses=PolicySerializer)
    def get(self, request: Request, pk: int) -> Response:
        return Response(PolicySerializer(_policy(pk)).data)

    @extend_schema(request=SavePolicySerializer, responses=PolicySerializer)
    def patch(self, request: Request, pk: int) -> Response:
        policy = _policy(pk)
        serializer = SavePolicySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        policy = policies.save_policy(
            _org(request),
            policy,
            serializer.service_data(),
            user=cast(User, request.user),
            request=request,
        )
        return Response(PolicySerializer(policy).data)

    @extend_schema(request=None, responses={204: None})
    def delete(self, request: Request, pk: int) -> Response:
        policies.delete_policy(_policy(pk), user=cast(User, request.user), request=request)
        return Response(status=status.HTTP_204_NO_CONTENT)


# ============================================================================= public API

POLICY_EXAMPLE = {
    "id": 3,
    "name": "Course pages",
    "description": "Our LMS, India and US only",
    "ttl": 300,
    "whitelisthref": ["*.example-lms.com", "example-lms.com"],
    "ipGeo": {"allow": ["IN", "US"]},
    "annotate": [
        {"type": "moving", "text": "{email}", "color": "#FFFFFF", "opacity": 0.6, "size": 15,
         "interval": 5000, "skip": 0}
    ],
    "watermarkTemplateId": None,
    "player": None,
    "offline": {"allowed": False},
    "createdAt": "2026-01-01T00:00:00Z",
    "updatedAt": "2026-01-01T00:00:00Z",
}  # fmt: skip

POLICY_ID = OpenApiParameter("policy_id", int, OpenApiParameter.PATH, description="Policy id")
MERGE_NOTE = (
    "Pass the id as `policyId` in `POST /v1/videos/{id}/otp`. The policy fills in what the OTP "
    "request leaves out; every field the request sends (`ttl`, `whitelisthref`, `ipGeo`, "
    "`annotate` or `watermarkTemplateId`, `player`) replaces the policy's value for that field. "
    '`offline` (`{"allowed": true, "rentalSeconds": 86400}`) is accepted only when a DRM '
    "provider with persistent licenses is configured and the plan includes offline downloads; "
    "otherwise it is refused with `offline_unavailable`."
)


class ApiPoliciesView(PublicApiView):
    levels = {"GET": VIEWER, "POST": EDITOR}
    idempotent_methods = frozenset({"POST"})

    @public_schema(
        tag="Policies",
        summary="List policies",
        level=VIEWER,
        operation_id="list_policies",
        responses=ApiPolicySerializer(many=True),
    )
    def get(self, request: Request) -> Response:
        return Response(ApiPolicySerializer(Policy.objects.all(), many=True).data)

    @public_schema(
        tag="Policies",
        summary="Create a policy",
        level=EDITOR,
        operation_id="create_policy",
        request=ApiSavePolicySerializer,
        responses={201: ApiPolicySerializer},
        errors=[400, 404, 409],
        idempotent=True,
        description=f"A reusable set of OTP rules. `name` is required. {MERGE_NOTE}",
        examples=[OpenApiExample("Policy", value=POLICY_EXAMPLE, response_only=True)],
    )
    def post(self, request: Request) -> Response:
        serializer = ApiSavePolicySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        policy = policies.save_policy(
            _org(request), None, serializer.service_data(), request=request, via="api"
        )
        return Response(ApiPolicySerializer(policy).data, status=status.HTTP_201_CREATED)


class ApiPolicyView(PublicApiView):
    levels = {"GET": VIEWER, "PUT": EDITOR, "DELETE": EDITOR}

    @public_schema(
        tag="Policies",
        summary="Get a policy",
        level=VIEWER,
        operation_id="get_policy",
        responses=ApiPolicySerializer,
        errors=[404],
        parameters=[POLICY_ID],
    )
    def get(self, request: Request, policy_id: int) -> Response:
        return Response(ApiPolicySerializer(_policy(policy_id)).data)

    @public_schema(
        tag="Policies",
        summary="Update a policy",
        level=EDITOR,
        operation_id="update_policy",
        request=ApiSavePolicySerializer,
        responses=ApiPolicySerializer,
        errors=[400, 404, 409],
        parameters=[POLICY_ID],
        description="Changes only the fields you send; send null to clear `ttl`, "
        "`watermarkTemplateId` or `player`.",
    )
    def put(self, request: Request, policy_id: int) -> Response:
        policy = _policy(policy_id)
        serializer = ApiSavePolicySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        policy = policies.save_policy(
            _org(request), policy, serializer.service_data(), request=request, via="api"
        )
        return Response(ApiPolicySerializer(policy).data)

    @public_schema(
        tag="Policies",
        summary="Delete a policy",
        level=EDITOR,
        operation_id="delete_policy",
        responses={204: None},
        errors=[404],
        parameters=[POLICY_ID],
        description="OTPs already minted with it keep their rules until they expire.",
    )
    def delete(self, request: Request, policy_id: int) -> Response:
        policies.delete_policy(_policy(policy_id), request=request, via="api")
        return Response(status=status.HTTP_204_NO_CONTENT)
