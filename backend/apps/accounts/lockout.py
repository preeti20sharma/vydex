"""django-axes lockout answer in the API error shape (the dashboard signs in over JSON)."""

from __future__ import annotations

from typing import Any

from django.conf import settings
from django.http import HttpRequest, JsonResponse


def lockout_response(
    request: HttpRequest, original_response: Any = None, credentials: Any = None
) -> JsonResponse:
    minutes = int(settings.AXES_COOLOFF_TIME.total_seconds() // 60)
    return JsonResponse(
        {
            "code": "locked_out",
            "message": f"Too many failed sign-in attempts. Try again in {minutes} minutes "
            "or reset your password.",
        },
        status=429,
    )
