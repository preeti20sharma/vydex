"""Support tickets: opening one, replying, and the emails each step sends.

Opening a ticket emails the support team (``SUPPORT_NOTIFY_EMAILS``) and sends the requester a
receipt. A customer reply reopens the ticket and emails the team; a staff reply (written in the
admin) marks it "awaiting your reply" and emails the requester.
"""

from __future__ import annotations

from typing import Any

from django.conf import settings
from django.db import transaction
from django.utils import timezone

from apps.accounts.models import Organization, User
from apps.core.tenancy import tenant_context
from workers.emails import send_templated_email

from .models import Ticket, TicketMessage


def ticket_url(ticket: Ticket) -> str:
    return f"{settings.DASHBOARD_URL}/support?ticket={ticket.pk}"


def admin_url(ticket: Ticket) -> str:
    return f"{settings.API_URL}/admin/support/ticket/{ticket.pk}/change/"


def _ticket_ctx(ticket: Ticket) -> dict[str, Any]:
    return {
        "ticket": {
            "id": ticket.pk,
            "subject": ticket.subject,
            "video_id": ticket.video_id,
            "page_url": ticket.page_url,
        },
        "org_name": ticket.organization.name,
        "category": ticket.get_category_display(),
        "priority": ticket.get_priority_display(),
        "ticket_url": ticket_url(ticket),
    }


@transaction.atomic
def open_ticket(org: Organization, user: User, data: dict[str, Any]) -> Ticket:
    now = timezone.now()
    with tenant_context(org):
        ticket = Ticket.objects.create(
            organization=org,
            subject=data["subject"].strip(),
            category=data.get("category") or Ticket.Category.OTHER,
            priority=data.get("priority") or Ticket.Priority.NORMAL,
            requester=user,
            requester_email=user.email,
            video_id=(data.get("video_id") or "").strip(),
            page_url=(data.get("page_url") or "").strip(),
            last_activity_at=now,
        )
    TicketMessage.objects.create(ticket=ticket, author=user, body=data["message"].strip())
    # Email contexts are plain data, so the worker never reads rows that may not be committed.
    ctx = _ticket_ctx(ticket)
    team = list(settings.SUPPORT_NOTIFY_EMAILS)
    if team:
        send_templated_email.delay(
            "support_ticket_created",
            team,
            {
                **ctx,
                "requester": f"{user.display_name} <{user.email}>",
                "body": data["message"].strip(),
                "admin_url": admin_url(ticket),
            },
        )
    send_templated_email.delay("support_ticket_received", [user.email], ctx)
    return ticket


@transaction.atomic
def reply(ticket: Ticket, author: User | None, body: str, *, staff: bool = False) -> TicketMessage:
    message = TicketMessage.objects.create(
        ticket=ticket, author=author, body=body.strip(), is_staff=staff
    )
    with tenant_context(ticket.organization):
        ticket.status = Ticket.Status.ANSWERED if staff else Ticket.Status.OPEN
        ticket.last_activity_at = timezone.now()
        ticket.save(update_fields=["status", "last_activity_at", "updated_at"])
    ctx = _ticket_ctx(ticket)
    if staff:
        recipients = [ticket.requester_email] if ticket.requester_email else []
        extra = {"author": f"{settings.BRAND_INFO['name']} support", "admin_url": ""}
    else:
        recipients = list(settings.SUPPORT_NOTIFY_EMAILS)
        name = author.display_name if author else "The customer"
        extra = {"author": name, "admin_url": admin_url(ticket)}
    if recipients:
        send_templated_email.delay(
            "support_ticket_reply", recipients, {**ctx, **extra, "body": message.body}
        )
    return message


def resolve(ticket: Ticket) -> Ticket:
    with tenant_context(ticket.organization):
        ticket.status = Ticket.Status.RESOLVED
        ticket.last_activity_at = timezone.now()
        ticket.save(update_fields=["status", "last_activity_at", "updated_at"])
    return ticket
