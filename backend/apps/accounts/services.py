"""Organization membership rules: provisioning at signup, invitations, roles and seats.

Views call these functions and turn ``TeamError`` into a 400/403/409 answer. Every rule about who
may change whom lives here, so the API, the admin and future tooling all enforce the same thing.
"""

from __future__ import annotations

from dataclasses import dataclass

from django.conf import settings
from django.db import transaction
from django.http import HttpRequest
from django.utils import timezone

from apps.billing.services import seat_limit as plan_seat_limit
from apps.billing.services import start_trial
from apps.core import audit
from apps.core.roles import Role
from apps.core.tenancy import tenant_context
from workers.emails import send_templated_email

from .models import Invitation, Membership, Organization, User, hash_token

PENDING_INVITE_SESSION_KEY = "pending_invite"


@dataclass
class TeamError(Exception):
    code: str
    message: str
    status: int = 400


# ----------------------------------------------------------------------------- signup


def default_org_name(user: User) -> str:
    first = (user.full_name or "").split(" ")[0] or user.email.split("@")[0]
    return f"{first}'s account"[:120]


@transaction.atomic
def create_organization(user: User, name: str, request: HttpRequest | None = None) -> Organization:
    """A new organization owned by ``user``. Starts the free trial on the user's first one only."""
    org = Organization.objects.create(name=name)
    Membership.objects.create(organization=org, user=user, role=Role.OWNER)
    with tenant_context(org):
        audit.record(organization=org, actor=user, action="org.created", request=request)
        if user.trial_started_at is None:
            subscription = start_trial(org)
            user.trial_started_at = timezone.now()
            user.save(update_fields=["trial_started_at"])
            audit.record(
                organization=org,
                actor=user,
                action="trial.started",
                target=subscription,
                request=request,
                expires_at=subscription.expires_at.isoformat(),
            )
    return org


def invite_from_session(request: HttpRequest | None) -> Invitation | None:
    """The still-pending invitation whose link this browser opened, if any."""
    session = getattr(request, "session", None)
    token = session.get(PENDING_INVITE_SESSION_KEY) if session is not None else None
    if not token:
        return None
    return Invitation.objects.pending().filter(token_hash=hash_token(token)).first()


def signup_allowed_for(email: str, request: HttpRequest | None) -> bool:
    """With ``SIGNUP_OPEN`` off, only the address an opened invitation was sent to may sign up."""
    if getattr(settings, "SIGNUP_OPEN", True):
        return True
    invite = invite_from_session(request)
    return invite is not None and invite.email.lower() == (email or "").lower()


def provision_new_user(user: User, request: HttpRequest | None) -> Membership:
    """Runs once per new user (email or OAuth signup).

    A signup that started from an invitation link joins that organization. Every other signup gets
    its own organization with a free trial.
    """
    invite = invite_from_session(request)
    if request is not None and hasattr(request, "session"):
        request.session.pop(PENDING_INVITE_SESSION_KEY, None)
    if invite is not None and invite.email.lower() == user.email.lower():
        return accept_invitation(invite, user, request)
    org = create_organization(user, default_org_name(user), request)
    return Membership.objects.get(organization=org, user=user)


# ----------------------------------------------------------------------------- seats


def seat_limit(org: Organization) -> int | None:
    """Seats of the plan in force (see ``apps.billing.services.seat_limit``)."""
    return plan_seat_limit(org)


def seats_used(org: Organization) -> int:
    """Members plus pending (unexpired, unrevoked) invitations: an invitation holds a seat."""
    return (
        Membership.objects.filter(organization=org).count()
        + Invitation.objects.pending().filter(organization=org).count()
    )


def _seat_error(limit: int) -> TeamError:
    return TeamError(
        "seat_limit_reached",
        f"Your plan includes {limit} team seats and all are in use. Remove a member, revoke "
        "an invitation or upgrade your plan.",
        status=409,
    )


def _check_seat_available(org: Organization) -> None:
    limit = seat_limit(org)
    if limit is not None and seats_used(org) >= limit:
        raise _seat_error(limit)


# ----------------------------------------------------------------------------- invitations


def _assignable(actor: Membership, role: str) -> None:
    if role == Role.OWNER and actor.role != Role.OWNER:
        raise TeamError("forbidden_role", "Only an owner can make someone an owner.", status=403)


def _send_invite_email(invite: Invitation, token: str, inviter: User) -> None:
    send_templated_email.delay(
        "team_invite",
        [invite.email],
        {
            "org_name": invite.organization.name,
            "inviter": inviter.display_name,
            "role": invite.get_role_display(),
            "accept_url": f"{settings.DASHBOARD_URL}/invite/{token}",
            "expires_at": invite.expires_at.strftime("%d %B %Y"),
        },
    )


@transaction.atomic
def invite_member(
    actor: Membership, email: str, role: str, request: HttpRequest | None = None
) -> Invitation:
    org = actor.organization
    email = email.strip().lower()
    _assignable(actor, role)
    if Membership.objects.filter(organization=org, user__email__iexact=email).exists():
        raise TeamError("already_member", f"{email} is already on this team.", status=409)
    if Invitation.objects.pending().filter(organization=org, email__iexact=email).exists():
        raise TeamError(
            "already_invited",
            f"{email} already has a pending invitation. Resend it from the list instead.",
            status=409,
        )
    _check_seat_available(org)
    invite = Invitation(organization=org, email=email, role=role, invited_by=actor.user)
    token = invite.issue_token()
    invite.save()
    _send_invite_email(invite, token, actor.user)
    with tenant_context(org):
        audit.record(
            organization=org,
            actor=actor.user,
            action="team.invited",
            target=invite,
            request=request,
            email=email,
            role=role,
        )
    return invite


def resend_invitation(actor: Membership, invite: Invitation) -> Invitation:
    if invite.accepted_at or invite.revoked_at:
        raise TeamError("not_pending", "This invitation was already used or revoked.", status=409)
    token = invite.issue_token()  # a new link; the old one stops working
    invite.save(update_fields=["token_hash", "expires_at", "updated_at"])
    _send_invite_email(invite, token, actor.user)
    return invite


def revoke_invitation(
    actor: Membership, invite: Invitation, request: HttpRequest | None = None
) -> None:
    if invite.accepted_at:
        raise TeamError("not_pending", "This invitation was already accepted.", status=409)
    if invite.revoked_at is None:
        invite.revoked_at = timezone.now()
        invite.save(update_fields=["revoked_at", "updated_at"])
        with tenant_context(actor.organization):
            audit.record(
                organization=actor.organization,
                actor=actor.user,
                action="team.invite_revoked",
                target=invite,
                request=request,
                email=invite.email,
            )


def find_invitation(token: str) -> Invitation | None:
    return (
        Invitation.objects.select_related("organization", "invited_by")
        .filter(token_hash=hash_token(token))
        .first()
    )


@transaction.atomic
def accept_invitation(
    invite: Invitation, user: User, request: HttpRequest | None = None
) -> Membership:
    invite = Invitation.objects.select_for_update().get(pk=invite.pk)
    if invite.status != "pending":
        raise TeamError(
            f"invite_{invite.status}", f"This invitation has been {invite.status}.", status=410
        )
    if invite.email.lower() != user.email.lower():
        raise TeamError(
            "wrong_account",
            f"This invitation was sent to {invite.email}. Sign in with that address to accept it.",
            status=403,
        )
    already_member = Membership.objects.filter(organization=invite.organization, user=user).exists()
    limit = seat_limit(invite.organization)
    # This invitation already holds a seat; refuse only if the plan shrank below what is in use.
    if not already_member and limit is not None and seats_used(invite.organization) > limit:
        raise _seat_error(limit)
    membership, created = Membership.objects.get_or_create(
        organization=invite.organization,
        user=user,
        defaults={"role": invite.role, "invited_by": invite.invited_by},
    )
    invite.accepted_at = timezone.now()
    invite.accepted_by = user
    invite.save(update_fields=["accepted_at", "accepted_by", "updated_at"])
    if created:
        with tenant_context(invite.organization):
            audit.record(
                organization=invite.organization,
                actor=user,
                action="team.joined",
                target=membership,
                request=request,
                role=membership.role,
            )
    return membership


# ----------------------------------------------------------------------------- members


def _owners(org: Organization) -> int:
    return Membership.objects.filter(organization=org, role=Role.OWNER).count()


def _may_manage(actor: Membership, target: Membership) -> None:
    if target.role == Role.OWNER and actor.role != Role.OWNER:
        raise TeamError("forbidden_role", "Only an owner can change another owner.", status=403)


@transaction.atomic
def change_role(
    actor: Membership, target: Membership, role: str, request: HttpRequest | None = None
) -> Membership:
    if target.role == role:
        return target
    _may_manage(actor, target)
    _assignable(actor, role)
    if target.role == Role.OWNER and _owners(target.organization) <= 1:
        raise TeamError(
            "last_owner",
            "Every organization needs an owner. Make someone else an owner first.",
            status=409,
        )
    previous = target.role
    target.role = role
    target.save(update_fields=["role", "updated_at"])
    with tenant_context(target.organization):
        audit.record(
            organization=target.organization,
            actor=actor.user,
            action="team.role_changed",
            target=target,
            request=request,
            email=target.user.email,
            previous=previous,
            role=role,
        )
    return target


@transaction.atomic
def remove_member(
    actor: Membership, target: Membership, request: HttpRequest | None = None
) -> None:
    """Remove ``target`` from the team. ``actor == target`` means leaving."""
    if actor.pk != target.pk:
        _may_manage(actor, target)
    if target.role == Role.OWNER and _owners(target.organization) <= 1:
        raise TeamError(
            "last_owner",
            "The last owner cannot leave. Make someone else an owner first, or delete the "
            "organization in Settings.",
            status=409,
        )
    org = target.organization
    with tenant_context(org):
        audit.record(
            organization=org,
            actor=actor.user,
            action="team.left" if actor.pk == target.pk else "team.removed",
            target=target,
            request=request,
            email=target.user.email,
        )
    target.delete()
