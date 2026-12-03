"""Request-level middleware: request ids, public-API host routing, active organization."""

from __future__ import annotations

import uuid
from collections.abc import Callable
from typing import TYPE_CHECKING

import structlog
from django.conf import settings
from django.core.exceptions import DisallowedHost
from django.http import HttpRequest, HttpResponse

from apps.core.tenancy import reset_current_organization, set_current_organization

if TYPE_CHECKING:
    from apps.accounts.models import Membership

ORG_HEADER = "HTTP_X_ORGANIZATION"
ORG_SESSION_KEY = "active_org_id"

GetResponse = Callable[[HttpRequest], HttpResponse]


class RequestContextMiddleware:
    """Assigns a request id, binds it to every log line and echoes it in ``X-Request-ID``."""

    def __init__(self, get_response: GetResponse) -> None:
        self.get_response = get_response

    def __call__(self, request: HttpRequest) -> HttpResponse:
        incoming = request.META.get("HTTP_X_REQUEST_ID", "")
        request_id = incoming if 0 < len(incoming) <= 64 else uuid.uuid4().hex
        request.request_id = request_id  # type: ignore[attr-defined]
        structlog.contextvars.clear_contextvars()
        structlog.contextvars.bind_contextvars(
            request_id=request_id, method=request.method, path=request.path
        )
        response = self.get_response(request)
        response["X-Request-ID"] = request_id
        return response


class PublicApiHostMiddleware:
    """Serves the public API at the root of ``PUBLIC_API_HOST`` (api.<domain>)."""

    def __init__(self, get_response: GetResponse) -> None:
        self.get_response = get_response

    def __call__(self, request: HttpRequest) -> HttpResponse:
        try:
            host = request.get_host().split(":")[0].lower()
        except DisallowedHost:
            host = ""  # CommonMiddleware rejects it with a 400
        if host and host == settings.PUBLIC_API_HOST.lower():
            request.urlconf = settings.PUBLIC_API_URLCONF  # type: ignore[attr-defined]
        return self.get_response(request)


def resolve_membership(request: HttpRequest) -> Membership | None:
    """Pick the active membership: X-Organization header, then session, then the oldest one."""
    from apps.accounts.models import Membership

    user = request.user
    if not user.is_authenticated:
        return None

    memberships = Membership.objects.select_related("organization").filter(
        user=user, organization__is_active=True
    )
    requested = request.META.get(ORG_HEADER) or request.session.get(ORG_SESSION_KEY)
    if requested:
        try:
            org_id = uuid.UUID(str(requested))
        except ValueError:
            return None
        # A header naming an org the user does not belong to yields no org (never a fallback),
        # so a forged header cannot silently act on a different tenant.
        return memberships.filter(organization_id=org_id).first()
    return memberships.order_by("created_at").first()


class ActiveOrganizationMiddleware:
    """Sets ``request.organization`` / ``request.membership`` and the tenant context."""

    def __init__(self, get_response: GetResponse) -> None:
        self.get_response = get_response

    def __call__(self, request: HttpRequest) -> HttpResponse:
        membership = resolve_membership(request)
        request.membership = membership  # type: ignore[attr-defined]
        request.organization = membership.organization if membership else None  # type: ignore[attr-defined]
        token = set_current_organization(request.organization)  # type: ignore[attr-defined]
        if membership is not None:
            structlog.contextvars.bind_contextvars(
                org_id=str(membership.organization_id), user_id=str(membership.user_id)
            )
        try:
            return self.get_response(request)
        finally:
            reset_current_organization(token)
