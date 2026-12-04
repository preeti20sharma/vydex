"""Hooks into allauth: provision an organization and trial for every new user, and audit-log
account security events (sign-in, password and two-factor changes) in each of the user's
organizations, so owners can see them in the audit log."""

from __future__ import annotations

from typing import Any

from allauth.account.signals import (
    password_changed,
    password_reset,
    password_set,
    user_logged_in,
    user_signed_up,
)
from allauth.mfa.signals import authenticator_added, authenticator_removed, authenticator_reset
from django.dispatch import receiver
from django.http import HttpRequest

from apps.core import audit
from apps.core.tenancy import tenant_context

from .models import Membership, User
from .services import provision_new_user


@receiver(user_signed_up)
def on_user_signed_up(sender: Any, request: HttpRequest, user: User, **kwargs: Any) -> None:
    provision_new_user(user, request)


def _record(user: User, action: str, request: HttpRequest | None, **metadata: Any) -> None:
    memberships = Membership.objects.filter(user=user, organization__is_active=True).select_related(
        "organization"
    )
    for membership in memberships:
        org = membership.organization
        with tenant_context(org):
            audit.record(organization=org, actor=user, action=action, request=request, **metadata)


@receiver(user_logged_in)
def on_logged_in(sender: Any, request: HttpRequest, user: User, **kwargs: Any) -> None:
    _record(user, "auth.signed_in", request)


@receiver(password_changed)
@receiver(password_set)
def on_password_changed(sender: Any, request: HttpRequest, user: User, **kwargs: Any) -> None:
    _record(user, "auth.password_changed", request)


@receiver(password_reset)
def on_password_reset(sender: Any, request: HttpRequest, user: User, **kwargs: Any) -> None:
    _record(user, "auth.password_reset", request)


@receiver(authenticator_added)
def on_mfa_added(sender: Any, request: HttpRequest, user: User, **kwargs: Any) -> None:
    _record(user, "auth.mfa_added", request, type=_kind(kwargs))


@receiver(authenticator_removed)
def on_mfa_removed(sender: Any, request: HttpRequest, user: User, **kwargs: Any) -> None:
    _record(user, "auth.mfa_removed", request, type=_kind(kwargs))


@receiver(authenticator_reset)
def on_mfa_reset(sender: Any, request: HttpRequest, user: User, **kwargs: Any) -> None:
    _record(user, "auth.recovery_codes_regenerated", request, type=_kind(kwargs))


def _kind(kwargs: dict[str, Any]) -> str:
    authenticator = kwargs.get("authenticator")
    return str(getattr(authenticator, "type", "")) if authenticator is not None else ""
