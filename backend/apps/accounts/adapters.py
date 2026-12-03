"""allauth adapters: branded emails sent through Celery, and names from OAuth profiles."""

from __future__ import annotations

from typing import Any

from allauth.account.adapter import DefaultAccountAdapter
from allauth.socialaccount.adapter import DefaultSocialAccountAdapter
from allauth.socialaccount.models import SocialLogin
from django.conf import settings
from django.http import HttpRequest

from workers.emails import send_message

from .models import User
from .services import invite_from_session, signup_allowed_for


class AccountAdapter(DefaultAccountAdapter):
    def is_open_for_signup(self, request: HttpRequest) -> bool:
        # Closed signups still admit people who opened an invitation link; the signup form then
        # checks that they use the invited address.
        return (
            bool(getattr(settings, "SIGNUP_OPEN", True)) or invite_from_session(request) is not None
        )

    def send_mail(self, template_prefix: str, email: str, context: dict[str, Any]) -> None:
        """Render now (the templates need the request), send on the ``default`` queue."""
        ctx = {"brand": settings.BRAND_INFO, **context}
        msg = self.render_mail(template_prefix, email, {"email": email, **ctx})
        html = next(
            (content for content, mime in getattr(msg, "alternatives", []) if mime == "text/html"),
            None,
        )
        send_message.delay(subject=str(msg.subject), body=str(msg.body), to=list(msg.to), html=html)


class SocialAccountAdapter(DefaultSocialAccountAdapter):
    def is_open_for_signup(self, request: HttpRequest, sociallogin: SocialLogin) -> bool:
        return signup_allowed_for(sociallogin.user.email, request)

    def populate_user(
        self, request: HttpRequest, sociallogin: SocialLogin, data: dict[str, Any]
    ) -> User:
        user: User = super().populate_user(request, sociallogin, data)
        name = data.get("name") or " ".join(
            part for part in (data.get("first_name"), data.get("last_name")) if part
        )
        user.full_name = (name or "").strip()[:150]
        return user
