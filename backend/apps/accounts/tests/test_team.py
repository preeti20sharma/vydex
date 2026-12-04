"""Team API: invitations, roles, seats and the rules that protect owners."""

from __future__ import annotations

import re
from collections.abc import Callable
from datetime import timedelta
from typing import Any
from urllib.parse import unquote

import pytest
from django.core import mail
from django.core.cache import cache
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.factories import UserFactory
from apps.accounts.models import Invitation, Membership, Organization, User
from apps.accounts.services import PENDING_INVITE_SESSION_KEY
from apps.billing.services import start_trial
from apps.core.models import AuditLog
from apps.core.roles import Role
from apps.core.tenancy import tenant_context

pytestmark = pytest.mark.django_db

TEAM = "/api/app/team/"


def client_for(user: User) -> APIClient:
    client = APIClient()
    client.force_login(user)
    return client


def invite(client: APIClient, email: str, role: str = Role.UPLOADER) -> Any:
    return client.post(f"{TEAM}invitations/", {"email": email, "role": role}, format="json")


def token_from_last_email() -> str:
    match = re.search(r"/app/invite/(\S+)", str(mail.outbox[-1].body))
    assert match
    return unquote(match.group(1))


@pytest.fixture
def trial_org(org: Organization) -> Organization:
    start_trial(org)  # 3 seats
    return org


def test_team_lists_members_invites_and_seats(
    owner_client: APIClient, trial_org: Organization, make_member: Callable[..., User]
) -> None:
    make_member(trial_org, Role.ANALYST)
    invite(owner_client, "new@example.com")
    data = owner_client.get(TEAM).json()
    assert [m["role"] for m in data["members"]] == ["owner", "analyst"]
    assert data["members"][0]["is_you"] is True
    assert [i["email"] for i in data["invitations"]] == ["new@example.com"]
    assert (data["seats_used"], data["seat_limit"]) == (3, 3)
    assert {r["value"] for r in data["roles"]} == {
        "owner",
        "admin",
        "uploader",
        "analyst",
        "billing",
    }


def test_members_without_manage_team_see_no_invitations(
    trial_org: Organization, owner: User, make_member: Callable[..., User]
) -> None:
    invite(client_for(owner), "new@example.com")
    analyst = make_member(trial_org, Role.ANALYST)
    data = client_for(analyst).get(TEAM).json()
    assert data["invitations"] == []
    assert invite(client_for(analyst), "x@example.com").status_code == 403


def test_invite_sends_email_and_records_audit(
    owner_client: APIClient, trial_org: Organization
) -> None:
    response = invite(owner_client, "New@Example.com", Role.ADMIN)
    assert response.status_code == 201
    assert response.json()["email"] == "new@example.com"
    assert mail.outbox[-1].to == ["new@example.com"]
    assert "Acme Learning" in mail.outbox[-1].subject
    assert "as Admin" in mail.outbox[-1].body
    # Only the hash is stored.
    token = token_from_last_email()
    assert not Invitation.objects.filter(token_hash=token).exists()
    with tenant_context(trial_org):
        assert AuditLog.objects.filter(action="team.invited").exists()


def test_seat_limit_counts_pending_invitations(
    owner_client: APIClient, trial_org: Organization
) -> None:
    assert invite(owner_client, "a@example.com").status_code == 201
    assert invite(owner_client, "b@example.com").status_code == 201
    full = invite(owner_client, "c@example.com")
    assert full.status_code == 409
    assert full.json()["code"] == "seat_limit_reached"


def test_duplicate_invite_and_existing_member_are_refused(
    owner_client: APIClient, trial_org: Organization, owner: User
) -> None:
    invite(owner_client, "a@example.com")
    assert invite(owner_client, "A@example.com").json()["code"] == "already_invited"
    assert invite(owner_client, owner.email).json()["code"] == "already_member"


def test_only_owners_invite_owners(
    trial_org: Organization, make_member: Callable[..., User]
) -> None:
    admin = make_member(trial_org, Role.ADMIN)
    response = invite(client_for(admin), "boss@example.com", Role.OWNER)
    assert response.status_code == 403
    assert response.json()["code"] == "forbidden_role"


def test_accept_invitation_as_existing_user(
    owner_client: APIClient, trial_org: Organization
) -> None:
    invite(owner_client, "joiner@example.com", Role.ANALYST)
    token = token_from_last_email()
    joiner: User = UserFactory.create(email="joiner@example.com")
    client = client_for(joiner)

    preview = client.get(f"/api/app/invitations/{token}/").json()
    assert (preview["organization"], preview["role"], preview["status"]) == (
        "Acme Learning",
        "Analyst",
        "pending",
    )
    me = client.post(f"/api/app/invitations/{token}/accept/").json()
    assert me["active"]["organization"]["name"] == "Acme Learning"
    assert me["active"]["organization"]["role"] == "analyst"
    assert client.post(f"/api/app/invitations/{token}/accept/").json()["code"] == "invite_accepted"


def test_invitation_for_another_address_cannot_be_used(
    owner_client: APIClient, trial_org: Organization
) -> None:
    invite(owner_client, "right@example.com")
    token = token_from_last_email()
    wrong: User = UserFactory.create(email="wrong@example.com")
    response = client_for(wrong).post(f"/api/app/invitations/{token}/accept/")
    assert response.status_code == 403
    assert response.json()["code"] == "wrong_account"
    assert not Membership.objects.filter(user=wrong).exists()


def test_expired_revoked_and_unknown_invitations(
    owner_client: APIClient, trial_org: Organization
) -> None:
    invite(owner_client, "late@example.com")
    token = token_from_last_email()
    Invitation.objects.update(expires_at=timezone.now() - timedelta(minutes=1))
    late: User = UserFactory.create(email="late@example.com")
    assert (
        client_for(late).post(f"/api/app/invitations/{token}/accept/").json()["code"]
        == "invite_expired"
    )
    assert APIClient().get("/api/app/invitations/nope/").status_code == 404

    invite(owner_client, "gone@example.com")
    pk = Invitation.objects.get(email="gone@example.com").pk
    assert owner_client.delete(f"{TEAM}invitations/{pk}/").status_code == 204
    assert Invitation.objects.get(pk=pk).status == "revoked"


def test_resend_issues_a_new_link(owner_client: APIClient, trial_org: Organization) -> None:
    invite(owner_client, "again@example.com")
    first = token_from_last_email()
    pk = Invitation.objects.get().pk
    assert owner_client.post(f"{TEAM}invitations/{pk}/resend/").status_code == 200
    second = token_from_last_email()
    assert first != second
    preview = APIClient().get(f"/api/app/invitations/{first}/")
    assert preview.status_code == 404


def test_signup_from_an_invitation_joins_instead_of_starting_a_trial(
    owner_client: APIClient, trial_org: Organization
) -> None:
    invite(owner_client, "fresh@example.com", Role.UPLOADER)
    token = token_from_last_email()
    visitor = APIClient()
    assert visitor.get(f"/api/app/invitations/{token}/").status_code == 200
    assert visitor.session[PENDING_INVITE_SESSION_KEY] == token
    visitor.post(
        "/api/auth/browser/v1/auth/signup",
        {
            "email": "fresh@example.com",
            "password": "a-strong-passphrase-42",
            "name": "Fresh",
            "terms": True,
        },
        format="json",
    )
    user = User.objects.get(email="fresh@example.com")
    memberships = list(Membership.objects.filter(user=user))
    assert [(m.organization_id, m.role) for m in memberships] == [(trial_org.pk, Role.UPLOADER)]
    assert user.trial_started_at is None


def _signup(client: APIClient, email: str) -> Any:
    body = {"email": email, "password": "a-strong-passphrase-42", "name": "N", "terms": True}
    return client.post("/api/auth/browser/v1/auth/signup", body, format="json")


@override_settings(SIGNUP_OPEN=False)
def test_closed_signups_admit_only_the_invited_address(
    owner_client: APIClient, trial_org: Organization
) -> None:
    cache.clear()
    # No invitation: signup is closed, and the form says why on the email field.
    stranger = _signup(APIClient(), "stranger@example.com")
    assert stranger.status_code == 400
    assert "invitation only" in stranger.json()["errors"][0]["message"]
    assert not User.objects.filter(email="stranger@example.com").exists()

    invite(owner_client, "invited@example.com")
    token = token_from_last_email()
    visitor = APIClient()
    visitor.get(f"/api/app/invitations/{token}/")
    # An opened invitation does not let a different address in.
    wrong = _signup(visitor, "other@example.com")
    assert wrong.status_code == 400
    assert wrong.json()["errors"][0]["param"] == "email"
    assert not User.objects.filter(email="other@example.com").exists()
    # The invited address joins the inviting organization.
    _signup(visitor, "invited@example.com")
    user = User.objects.get(email="invited@example.com")
    assert list(Membership.objects.filter(user=user).values_list("organization_id", flat=True)) == [
        trial_org.pk
    ]


# ----------------------------------------------------------------------------- roles and removal


def test_change_role(
    owner_client: APIClient, trial_org: Organization, make_member: Callable[..., User]
) -> None:
    member = make_member(trial_org, Role.UPLOADER)
    pk = Membership.objects.get(user=member).pk
    response = owner_client.patch(f"{TEAM}members/{pk}/", {"role": "admin"}, format="json")
    assert response.status_code == 200
    assert response.json()["role"] == "admin"
    with tenant_context(trial_org):
        entry = AuditLog.objects.get(action="team.role_changed")
    assert entry.metadata["previous"] == "uploader"


def test_last_owner_cannot_be_demoted_or_leave(owner_client: APIClient, owner: User) -> None:
    pk = Membership.objects.get(user=owner).pk
    demote = owner_client.patch(f"{TEAM}members/{pk}/", {"role": "admin"}, format="json")
    assert demote.json()["code"] == "last_owner"
    leave = owner_client.delete(f"{TEAM}members/{pk}/")
    assert leave.json()["code"] == "last_owner"


def test_admins_cannot_touch_owners(
    org: Organization, owner: User, make_member: Callable[..., User]
) -> None:
    admin = make_member(org, Role.ADMIN)
    owner_pk = Membership.objects.get(user=owner).pk
    client = client_for(admin)
    assert (
        client.patch(f"{TEAM}members/{owner_pk}/", {"role": "billing"}, format="json").status_code
        == 403
    )
    assert client.delete(f"{TEAM}members/{owner_pk}/").status_code == 403


def test_member_can_leave_but_not_remove_others(
    org: Organization, make_member: Callable[..., User]
) -> None:
    analyst = make_member(org, Role.ANALYST)
    other = make_member(org, Role.UPLOADER)
    client = client_for(analyst)
    other_pk = Membership.objects.get(user=other).pk
    assert client.delete(f"{TEAM}members/{other_pk}/").status_code == 403
    own_pk = Membership.objects.get(user=analyst).pk
    assert client.delete(f"{TEAM}members/{own_pk}/").status_code == 204
    assert not Membership.objects.filter(user=analyst).exists()


def test_members_of_other_orgs_are_invisible(
    owner_client: APIClient, other_org: Organization, make_member: Callable[..., User]
) -> None:
    stranger = make_member(other_org, Role.UPLOADER)
    pk = Membership.objects.get(user=stranger).pk
    assert (
        owner_client.patch(f"{TEAM}members/{pk}/", {"role": "admin"}, format="json").status_code
        == 404
    )
    assert owner_client.delete(f"{TEAM}members/{pk}/").status_code == 404


# ----------------------------------------------------------------------------- organization


def test_rename_needs_manage_org(
    org: Organization, owner_client: APIClient, make_member: Callable[..., User]
) -> None:
    assert (
        owner_client.patch("/api/app/organization/", {"name": "  Acme  "}, format="json").json()[
            "name"
        ]
        == "Acme"
    )
    analyst = make_member(org, Role.ANALYST)
    assert (
        client_for(analyst)
        .patch("/api/app/organization/", {"name": "Nope"}, format="json")
        .status_code
        == 403
    )
    assert client_for(analyst).get("/api/app/organization/").json()["name"] == "Acme"


def test_second_organization_gets_no_second_trial(owner_client: APIClient, owner: User) -> None:
    owner.trial_started_at = timezone.now()
    owner.save()
    me = owner_client.post(
        "/api/app/organizations/", {"name": "Side project"}, format="json"
    ).json()
    assert me["active"]["organization"]["name"] == "Side project"
    assert me["active"]["organization"]["role"] == "owner"
    assert me["active"]["subscription"] is None
