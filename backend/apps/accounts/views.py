"""Dashboard session, organization and team endpoints.

Sign-in, signup, email verification, password reset and two-factor are served by allauth's
headless API at /api/auth/browser/v1/... (see README "Authentication").
"""

from __future__ import annotations

from typing import Any, cast

from django.http import FileResponse
from django.shortcuts import get_object_or_404
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import ensure_csrf_cookie
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema
from rest_framework import status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.billing.dashboard import me_usage
from apps.billing.services import current_subscription
from apps.core import audit
from apps.core.middleware import ORG_SESSION_KEY
from apps.core.permissions import HasActiveOrganization, requires
from apps.core.roles import ROLE_CAPABILITIES, Capability, role_has
from apps.core.tenancy import tenant_context
from apps.videos.services import usage as video_usage

from . import services
from .models import DataExport, Invitation, Membership, Organization, User
from .serializers import (
    CreateInvitationSerializer,
    CreateOrganizationSerializer,
    DataExportSerializer,
    DeleteOrganizationSerializer,
    InvitationPreviewSerializer,
    InvitationSerializer,
    MemberSerializer,
    MeSerializer,
    OrganizationSerializer,
    RoleSerializer,
    SetActiveOrganizationSerializer,
    TeamSerializer,
    role_catalog,
)


def _user(request: Request) -> User:
    """Views below require IsAuthenticated, so the user is never anonymous here."""
    return cast(User, request.user)


def _membership(request: Request) -> Membership:
    return cast(Membership, request.membership)  # type: ignore[attr-defined]


def _error(exc: services.TeamError) -> Response:
    return Response({"code": exc.code, "message": exc.message}, status=exc.status)


def _activate(request: Request, membership: Membership) -> None:
    request.session[ORG_SESSION_KEY] = str(membership.organization_id)
    request.organization = membership.organization  # type: ignore[attr-defined]
    request.membership = membership  # type: ignore[attr-defined]


def _me_payload(request: Request) -> dict[str, Any]:
    memberships = (
        Membership.objects.select_related("organization")
        .filter(user=_user(request), organization__is_active=True)
        .order_by("created_at")
    )
    membership: Membership | None = getattr(request, "membership", None)
    active = None
    if membership is not None:
        org = membership.organization
        library = video_usage(org)
        active = {
            "organization": membership,
            "capabilities": sorted(ROLE_CAPABILITIES.get(membership.role, frozenset())),
            "subscription": current_subscription(org),
            "usage": me_usage(org, library.storage_bytes, library.videos),
        }
    return MeSerializer(
        {
            "user": _user(request),
            "organizations": memberships,
            "active_organization": membership.organization_id if membership else None,
            "active": active,
        }
    ).data


# ----------------------------------------------------------------------------- session


class MeView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(
        tags=["session"], summary="Current user and organizations", responses=MeSerializer
    )
    def get(self, request: Request) -> Response:
        return Response(_me_payload(request))


@method_decorator(ensure_csrf_cookie, name="dispatch")
class CsrfView(APIView):
    """Sets the CSRF cookie so the SPA can send ``X-CSRFToken`` on writes."""

    authentication_classes = []
    permission_classes = [AllowAny]

    @extend_schema(tags=["session"], summary="Issue CSRF cookie", responses={204: None})
    def get(self, request: Request) -> Response:
        return Response(status=status.HTTP_204_NO_CONTENT)


class ActiveOrganizationView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(
        tags=["session"],
        summary="Switch active organization",
        request=SetActiveOrganizationSerializer,
        responses=MeSerializer,
    )
    def put(self, request: Request) -> Response:
        serializer = SetActiveOrganizationSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        membership = (
            Membership.objects.select_related("organization")
            .filter(
                user=_user(request),
                organization_id=serializer.validated_data["organization_id"],
                organization__is_active=True,
            )
            .first()
        )
        if membership is None:
            return Response(
                {"code": "not_found", "message": "Organization not found."},
                status=status.HTTP_404_NOT_FOUND,
            )
        _activate(request, membership)
        return Response(_me_payload(request))


# ----------------------------------------------------------------------------- organizations


class OrganizationsView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(
        tags=["organization"],
        summary="Create an organization",
        description="You become its owner and it becomes active. Only your first organization "
        "gets the free trial.",
        request=CreateOrganizationSerializer,
        responses={201: MeSerializer},
    )
    def post(self, request: Request) -> Response:
        serializer = CreateOrganizationSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        org = services.create_organization(
            _user(request), serializer.validated_data["name"], request
        )
        _activate(request, Membership.objects.get(organization=org, user=_user(request)))
        return Response(_me_payload(request), status=status.HTTP_201_CREATED)


class OrganizationView(APIView):
    permission_classes = [IsAuthenticated, HasActiveOrganization]

    def get_permissions(self) -> list[Any]:
        permissions = list(super().get_permissions())
        if self.request.method == "PATCH":
            permissions.append(requires(Capability.MANAGE_ORG)())
        return permissions

    @extend_schema(
        tags=["organization"], summary="Active organization", responses=OrganizationSerializer
    )
    def get(self, request: Request) -> Response:
        return Response(OrganizationSerializer(request.organization).data)  # type: ignore[attr-defined]

    @extend_schema(
        tags=["organization"],
        summary="Rename the active organization",
        request=OrganizationSerializer,
        responses=OrganizationSerializer,
    )
    def patch(self, request: Request) -> Response:
        org: Organization = request.organization  # type: ignore[attr-defined]
        serializer = OrganizationSerializer(org, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        previous = org.name
        serializer.save()
        with tenant_context(org):
            audit.record(
                organization=org,
                actor=_user(request),
                action="org.renamed",
                request=request,
                previous=previous,
                name=org.name,
            )
        return Response(serializer.data)


class DeleteOrganizationView(APIView):
    permission_classes = [IsAuthenticated, HasActiveOrganization, requires(Capability.DELETE_ORG)]

    @extend_schema(
        tags=["organization"],
        summary="Delete the active organization",
        description="Owners only. Type the organization's name in `confirm`. The organization is "
        "switched off at once (playback, API keys and webhooks stop) and every video file, event "
        "and record is then deleted for good. Export your data first.",
        request=DeleteOrganizationSerializer,
        responses={204: None},
    )
    def post(self, request: Request) -> Response:
        from . import gdpr

        org: Organization = request.organization  # type: ignore[attr-defined]
        serializer = DeleteOrganizationSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        gdpr.delete_organization(org, _user(request), serializer.validated_data["confirm"], request)
        request.session.pop(ORG_SESSION_KEY, None)
        return Response(status=status.HTTP_204_NO_CONTENT)


class DataExportsView(APIView):
    """GDPR data exports of the active organization (owners and admins)."""

    permission_classes = [IsAuthenticated, HasActiveOrganization, requires(Capability.MANAGE_ORG)]

    @extend_schema(
        tags=["organization"], summary="Data exports", responses=DataExportSerializer(many=True)
    )
    def get(self, request: Request) -> Response:
        rows = DataExport.objects.select_related("requested_by")[:20]
        return Response(DataExportSerializer(rows, many=True).data)

    @extend_schema(
        tags=["organization"],
        summary="Request a data export",
        description="Builds a ZIP of JSON files with the organization's data in the background "
        "and emails you when it is ready. Secrets are never included.",
        request=None,
        responses={202: DataExportSerializer},
    )
    def post(self, request: Request) -> Response:
        from . import gdpr

        org: Organization = request.organization  # type: ignore[attr-defined]
        export = gdpr.request_export(org, _user(request), request)
        return Response(DataExportSerializer(export).data, status=status.HTTP_202_ACCEPTED)


class DataExportDownloadView(APIView):
    permission_classes = [IsAuthenticated, HasActiveOrganization, requires(Capability.MANAGE_ORG)]

    @extend_schema(
        tags=["organization"],
        summary="Download a data export",
        responses={(200, "application/zip"): OpenApiTypes.BINARY},
    )
    def get(self, request: Request, pk: int) -> FileResponse:
        from . import gdpr

        export = get_object_or_404(DataExport.objects.all(), pk=pk)
        handle = gdpr.open_export(export)
        org: Organization = request.organization  # type: ignore[attr-defined]
        audit.record(
            organization=org,
            actor=_user(request),
            action="org.export_downloaded",
            target=export,
            request=request,
        )
        return FileResponse(
            handle,
            as_attachment=True,
            filename=f"{org.slug}-export-{export.pk}.zip",
            content_type="application/zip",
        )


# ----------------------------------------------------------------------------- team


class TeamView(APIView):
    permission_classes = [IsAuthenticated, HasActiveOrganization]

    @extend_schema(
        tags=["team"],
        summary="Members, pending invitations and seats",
        description="Invitations are listed only for roles that can manage the team.",
        responses=TeamSerializer,
    )
    def get(self, request: Request) -> Response:
        org: Organization = request.organization  # type: ignore[attr-defined]
        members = Membership.objects.select_related("user").filter(organization=org)
        can_manage = role_has(_membership(request).role, Capability.MANAGE_TEAM)
        invites = (
            Invitation.objects.pending().select_related("invited_by").filter(organization=org)
            if can_manage
            else Invitation.objects.none()
        )
        data = {
            "members": MemberSerializer(members, many=True, context={"request": request}).data,
            "invitations": InvitationSerializer(invites, many=True).data,
            "seats_used": services.seats_used(org),
            "seat_limit": services.seat_limit(org),
            "roles": role_catalog(),
        }
        return Response(data)


class MemberView(APIView):
    permission_classes = [IsAuthenticated, HasActiveOrganization]

    def _target(self, request: Request, pk: int) -> Membership:
        return get_object_or_404(
            Membership.objects.select_related("user", "organization"),
            pk=pk,
            organization=request.organization,  # type: ignore[attr-defined]
        )

    @extend_schema(
        tags=["team"],
        summary="Change a member's role",
        request=RoleSerializer,
        responses=MemberSerializer,
    )
    def patch(self, request: Request, pk: int) -> Response:
        actor = _membership(request)
        if not role_has(actor.role, Capability.MANAGE_TEAM):
            return Response(
                {"code": "permission_denied", "message": "Your role does not allow this action."},
                status=status.HTTP_403_FORBIDDEN,
            )
        serializer = RoleSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            member = services.change_role(
                actor, self._target(request, pk), serializer.validated_data["role"], request
            )
        except services.TeamError as exc:
            return _error(exc)
        return Response(MemberSerializer(member, context={"request": request}).data)

    @extend_schema(
        tags=["team"],
        summary="Remove a member, or leave the organization",
        description="Any member may remove themselves. Removing others needs the manage-team "
        "capability.",
        responses={204: None},
    )
    def delete(self, request: Request, pk: int) -> Response:
        actor = _membership(request)
        target = self._target(request, pk)
        if target.pk != actor.pk and not role_has(actor.role, Capability.MANAGE_TEAM):
            return Response(
                {"code": "permission_denied", "message": "Your role does not allow this action."},
                status=status.HTTP_403_FORBIDDEN,
            )
        try:
            services.remove_member(actor, target, request)
        except services.TeamError as exc:
            return _error(exc)
        if target.pk == actor.pk:
            request.session.pop(ORG_SESSION_KEY, None)
        return Response(status=status.HTTP_204_NO_CONTENT)


class InvitationsView(APIView):
    permission_classes = [IsAuthenticated, HasActiveOrganization, requires(Capability.MANAGE_TEAM)]

    @extend_schema(
        tags=["team"],
        summary="Invite someone by email",
        request=CreateInvitationSerializer,
        responses={201: InvitationSerializer},
    )
    def post(self, request: Request) -> Response:
        serializer = CreateInvitationSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            invite = services.invite_member(
                _membership(request),
                serializer.validated_data["email"],
                serializer.validated_data["role"],
                request,
            )
        except services.TeamError as exc:
            return _error(exc)
        return Response(InvitationSerializer(invite).data, status=status.HTTP_201_CREATED)


class InvitationView(APIView):
    permission_classes = [IsAuthenticated, HasActiveOrganization, requires(Capability.MANAGE_TEAM)]

    def _invite(self, request: Request, pk: int) -> Invitation:
        return get_object_or_404(
            Invitation.objects.select_related("organization"),
            pk=pk,
            organization=request.organization,  # type: ignore[attr-defined]
        )

    @extend_schema(tags=["team"], summary="Revoke an invitation", responses={204: None})
    def delete(self, request: Request, pk: int) -> Response:
        try:
            services.revoke_invitation(_membership(request), self._invite(request, pk), request)
        except services.TeamError as exc:
            return _error(exc)
        return Response(status=status.HTTP_204_NO_CONTENT)


class ResendInvitationView(InvitationView):
    @extend_schema(
        tags=["team"],
        summary="Send the invitation again",
        description="Issues a new link valid for 7 days; the previous link stops working.",
        request=None,
        responses=InvitationSerializer,
    )
    def post(self, request: Request, pk: int) -> Response:
        try:
            invite = services.resend_invitation(_membership(request), self._invite(request, pk))
        except services.TeamError as exc:
            return _error(exc)
        return Response(InvitationSerializer(invite).data)


class InvitationPreviewView(APIView):
    """Opened from the email link, signed in or not."""

    permission_classes = [AllowAny]

    @extend_schema(
        tags=["team"],
        summary="Look up an invitation by its token",
        description="Also remembers the token in the session, so signing up from this page joins "
        "the organization instead of starting a new trial.",
        responses=InvitationPreviewSerializer,
    )
    def get(self, request: Request, token: str) -> Response:
        invite = services.find_invitation(token)
        if invite is None:
            return Response(
                {"code": "not_found", "message": "This invitation link is not valid."},
                status=status.HTTP_404_NOT_FOUND,
            )
        if invite.status == "pending":
            request.session[services.PENDING_INVITE_SESSION_KEY] = token
        return Response(
            InvitationPreviewSerializer(
                {
                    "organization": invite.organization.name,
                    "email": invite.email,
                    "role": invite.get_role_display(),
                    "invited_by": invite.invited_by.display_name if invite.invited_by else None,
                    "status": invite.status,
                    "expires_at": invite.expires_at,
                }
            ).data
        )


class AcceptInvitationView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(
        tags=["team"],
        summary="Accept an invitation",
        description="Joins the organization and makes it the active one.",
        request=None,
        responses=MeSerializer,
    )
    def post(self, request: Request, token: str) -> Response:
        invite = services.find_invitation(token)
        if invite is None:
            return Response(
                {"code": "not_found", "message": "This invitation link is not valid."},
                status=status.HTTP_404_NOT_FOUND,
            )
        try:
            membership = services.accept_invitation(invite, _user(request), request)
        except services.TeamError as exc:
            return _error(exc)
        request.session.pop(services.PENDING_INVITE_SESSION_KEY, None)
        _activate(request, membership)
        return Response(_me_payload(request))
