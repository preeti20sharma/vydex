from collections.abc import Callable

import pytest
from django.http import HttpRequest
from django.test import Client
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.test import APIClient, APIRequestFactory, force_authenticate
from rest_framework.views import APIView

from apps.accounts.models import Organization, User
from apps.core.middleware import ActiveOrganizationMiddleware
from apps.core.permissions import HasActiveOrganization, requires
from apps.core.roles import ROLE_CAPABILITIES, Capability, Role, role_has
from apps.core.tenancy import get_current_organization

pytestmark = pytest.mark.django_db


def test_me_returns_memberships_and_default_org(owner_client: APIClient, org: Organization) -> None:
    body = owner_client.get("/api/app/me/").json()
    assert body["active_organization"] == str(org.pk)
    assert [o["role"] for o in body["organizations"]] == ["owner"]


def test_me_requires_login(api_client: APIClient) -> None:
    assert api_client.get("/api/app/me/").status_code == 403


def test_header_selects_org_only_if_member(
    owner_client: APIClient, owner: User, org: Organization, other_org: Organization
) -> None:
    body = owner_client.get("/api/app/me/", HTTP_X_ORGANIZATION=str(other_org.pk)).json()
    # Not a member of other_org: no active org, and never a silent fallback to org.
    assert body["active_organization"] is None

    body = owner_client.get("/api/app/me/", HTTP_X_ORGANIZATION="not-a-uuid").json()
    assert body["active_organization"] is None


def test_switch_active_org(
    owner_client: APIClient,
    owner: User,
    org: Organization,
    other_org: Organization,
    make_member: Callable[..., User],
) -> None:
    from apps.accounts.factories import MembershipFactory

    MembershipFactory(organization=other_org, user=owner, role=Role.ANALYST)
    response = owner_client.put(
        "/api/app/me/active-organization/", {"organization_id": str(other_org.pk)}, format="json"
    )
    assert response.status_code == 200
    assert response.json()["active_organization"] == str(other_org.pk)
    # The session remembers the choice.
    assert owner_client.get("/api/app/me/").json()["active_organization"] == str(other_org.pk)


def test_cannot_switch_to_foreign_org(owner_client: APIClient, other_org: Organization) -> None:
    response = owner_client.put(
        "/api/app/me/active-organization/", {"organization_id": str(other_org.pk)}, format="json"
    )
    assert response.status_code == 404
    assert response.json()["code"] == "not_found"


def test_middleware_resets_tenant_context(owner: User, org: Organization) -> None:
    seen: list[Organization | None] = []

    def view(request: HttpRequest):
        seen.append(get_current_organization())
        from django.http import HttpResponse

        return HttpResponse()

    request = HttpRequest()
    request.user = owner
    request.session = {}  # type: ignore[assignment]
    ActiveOrganizationMiddleware(view)(request)
    assert seen == [org]
    assert get_current_organization() is None


def test_csrf_endpoint_sets_cookie(client: Client) -> None:
    response = client.get("/api/app/csrf/")
    assert response.status_code == 204
    assert "vs_csrftoken" in response.cookies


@pytest.mark.parametrize(
    ("role", "capability", "allowed"),
    [
        (Role.OWNER, Capability.DELETE_ORG, True),
        (Role.ADMIN, Capability.DELETE_ORG, False),
        (Role.ADMIN, Capability.MANAGE_TEAM, True),
        (Role.UPLOADER, Capability.UPLOAD, True),
        (Role.UPLOADER, Capability.MANAGE_DEVELOPERS, False),
        (Role.ANALYST, Capability.VIEW_ANALYTICS, True),
        (Role.ANALYST, Capability.UPLOAD, False),
        (Role.BILLING, Capability.MANAGE_BILLING, True),
        (Role.BILLING, Capability.VIEW_CONTENT, False),
    ],
)
def test_role_capabilities(role: str, capability: Capability, allowed: bool) -> None:
    assert role_has(role, capability) is allowed


def test_every_role_is_mapped() -> None:
    assert set(ROLE_CAPABILITIES) == set(Role.values)


class _UploadView(APIView):
    permission_classes = [IsAuthenticated, HasActiveOrganization, requires(Capability.UPLOAD)]

    def get(self, request):
        return Response({"ok": True})


@pytest.mark.parametrize(("role", "status"), [(Role.UPLOADER, 200), (Role.ANALYST, 403)])
def test_requires_capability(
    org: Organization, make_member: Callable[..., User], role: str, status: int
) -> None:
    user = make_member(org, role)
    request = APIRequestFactory().get("/x")
    force_authenticate(request, user)
    request.membership = user.memberships.get()  # type: ignore[attr-defined]
    request.organization = org  # type: ignore[attr-defined]
    assert _UploadView.as_view()(request).status_code == status


def test_no_membership_is_denied(owner: User) -> None:
    request = APIRequestFactory().get("/x")
    force_authenticate(request, owner)
    assert _UploadView.as_view()(request).status_code == 403
