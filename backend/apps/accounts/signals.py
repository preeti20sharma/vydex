"""Hooks into allauth: provision an organization and trial for every new user."""

from __future__ import annotations

from typing import Any

from allauth.account.signals import user_signed_up
from django.dispatch import receiver
from django.http import HttpRequest

from .models import User
from .services import provision_new_user


@receiver(user_signed_up)
def on_user_signed_up(sender: Any, request: HttpRequest, user: User, **kwargs: Any) -> None:
    provision_new_user(user, request)
