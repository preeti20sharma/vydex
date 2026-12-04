"""Support tickets from the dashboard."""

from __future__ import annotations

from collections.abc import Callable

import pytest
from django.core import mail
from django.test import override_settings
from rest_framework.test import APIClient

from apps.accounts.models import Organization, User
from apps.core.roles import Role
from apps.support import services
from apps.support.models import Ticket

pytestmark = pytest.mark.django_db

SUPPORT = "/api/app/support/"
TICKET = {
    "subject": "Video will not play on Safari",
    "category": "playback",
    "priority": "high",
    "message": "Learners on Safari 17 see a black screen on every video since this morning.",
    "video_id": "abc123",
    "page_url": "https://academy.example.com/course/1",
}


def client_for(user: User) -> APIClient:
    client = APIClient()
    client.force_login(user)
    return client


def test_opening_a_ticket_emails_support_and_the_requester(
    owner_client: APIClient, owner: User, org: Organization
) -> None:
    response = owner_client.post(f"{SUPPORT}tickets/", TICKET, format="json")
    assert response.status_code == 201, response.json()
    data = response.json()
    assert (data["status"], data["priority"], data["category"]) == ("open", "high", "playback")
    assert data["messages"][0]["body"].startswith("Learners on Safari")
    assert len(mail.outbox) == 2
    team, receipt = mail.outbox
    assert team.to == ["support@example.com"]
    assert "Safari 17" in str(team.body)
    assert org.name in team.subject
    assert receipt.to == [owner.email]
    assert f"#{data['id']}" in receipt.subject


def test_list_detail_and_reply(
    owner_client: APIClient, org: Organization, make_member: Callable[..., User]
) -> None:
    ticket_id = owner_client.post(f"{SUPPORT}tickets/", TICKET, format="json").json()["id"]
    # Every member sees the organization's tickets.
    uploader = client_for(make_member(org, Role.UPLOADER))
    listing = uploader.get(f"{SUPPORT}tickets/").json()
    assert [t["id"] for t in listing] == [ticket_id]
    assert listing[0]["replies"] == 0

    ticket = Ticket.unscoped.get(pk=ticket_id)
    staff = User.objects.create_user("agent@example.com", "pw", is_staff=True)
    mail.outbox.clear()
    services.reply(ticket, staff, "Please clear the cache and try again.", staff=True)
    assert mail.outbox[-1].to == [ticket.requester_email]
    detail = uploader.get(f"{SUPPORT}tickets/{ticket_id}/").json()
    assert detail["status"] == "answered"
    assert detail["messages"][-1]["author"] == "Support team"
    assert detail["replies"] == 1

    mail.outbox.clear()
    reply = uploader.post(
        f"{SUPPORT}tickets/{ticket_id}/messages/", {"message": "Still black."}, format="json"
    )
    assert reply.status_code == 201
    assert reply.json()["status"] == "open"
    assert mail.outbox[-1].to == ["support@example.com"]

    resolved = owner_client.post(f"{SUPPORT}tickets/{ticket_id}/resolve/").json()
    assert resolved["status"] == "resolved"
    assert owner_client.get(f"{SUPPORT}tickets/?status=open").json() == []


def test_tickets_are_tenant_scoped(
    owner_client: APIClient, other_org: Organization, make_member: Callable[..., User]
) -> None:
    rival = client_for(make_member(other_org, Role.OWNER))
    theirs = rival.post(f"{SUPPORT}tickets/", TICKET, format="json").json()["id"]
    assert owner_client.get(f"{SUPPORT}tickets/").json() == []
    assert owner_client.get(f"{SUPPORT}tickets/{theirs}/").status_code == 404
    reply = owner_client.post(
        f"{SUPPORT}tickets/{theirs}/messages/", {"message": "hi"}, format="json"
    )
    assert reply.status_code == 404


def test_validation_and_sign_in_required(owner_client: APIClient) -> None:
    bad = owner_client.post(f"{SUPPORT}tickets/", {"subject": "Hi", "message": "short"})
    assert bad.status_code == 400
    assert {"subject", "message"} <= set(bad.json()["details"])
    assert APIClient().get(f"{SUPPORT}tickets/").status_code in (401, 403)


@override_settings(DEMO_CALENDAR_URL="https://cal.example.com/demo")
def test_support_info(owner_client: APIClient) -> None:
    data = owner_client.get(SUPPORT).json()
    assert data["demo_calendar_url"] == "https://cal.example.com/demo"
    assert data["support_email"].startswith("support@")
    assert {"value": "playback", "label": "Playback"} in data["categories"]
