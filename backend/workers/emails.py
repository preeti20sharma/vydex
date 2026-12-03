"""Transactional email, sent off the request path on the ``default`` queue."""

from __future__ import annotations

from typing import Any

from celery import shared_task
from django.conf import settings
from django.core.mail import EmailMultiAlternatives
from django.template.loader import render_to_string

from workers.base import BaseTask


@shared_task(base=BaseTask, name="workers.emails.send_templated_email")
def send_templated_email(template: str, to: list[str], context: dict[str, Any]) -> int:
    """Render ``emails/<template>.txt`` (+ optional ``.html``) and send it.

    Context always includes ``brand`` so templates never hard-code the product name.
    """
    ctx = {"brand": settings.BRAND_INFO, **context}
    subject = render_to_string(f"emails/{template}.subject.txt", ctx).strip()
    text_body = render_to_string(f"emails/{template}.txt", ctx)
    message = EmailMultiAlternatives(subject=subject, body=text_body, to=to)
    try:
        html_body: str = render_to_string(f"emails/{template}.html", ctx)
    except Exception:
        html_body = ""
    if html_body:
        message.attach_alternative(html_body, "text/html")
    return message.send()


@shared_task(base=BaseTask, name="workers.emails.send_message")
def send_message(subject: str, body: str, to: list[str], html: str | None = None) -> int:
    """Send an already-rendered message (allauth renders its own templates with the request)."""
    message = EmailMultiAlternatives(subject=subject, body=body, to=to)
    if html:
        message.attach_alternative(html, "text/html")
    return message.send()
