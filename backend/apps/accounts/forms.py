"""Extra signup fields for allauth (ACCOUNT_SIGNUP_FORM_CLASS)."""

from __future__ import annotations

from typing import Any

from allauth.core import context
from django import forms
from django.http import HttpRequest

from .models import User
from .services import signup_allowed_for


class SignupForm(forms.Form):
    name = forms.CharField(max_length=150, strip=True)
    terms = forms.BooleanField(
        required=True, error_messages={"required": "Please accept the terms to continue."}
    )

    def clean(self) -> dict[str, Any]:
        cleaned: dict[str, Any] = super().clean() or {}
        email = cleaned.get("email")
        if email and not signup_allowed_for(email, context.request):
            self.add_error(
                "email",
                "Sign-ups are by invitation only. Use the address your invitation was sent to.",
            )
        return cleaned

    def signup(self, request: HttpRequest, user: User, **kwargs: Any) -> None:
        user.full_name = self.cleaned_data["name"]
        user.save(update_fields=["full_name"])
