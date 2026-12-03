"""One error shape for both APIs: ``{"code": str, "message": str, "details": any}``."""

from __future__ import annotations

from typing import Any

from rest_framework import status
from rest_framework.exceptions import APIException, ValidationError
from rest_framework.response import Response
from rest_framework.views import exception_handler

from apps.core.tenancy import CrossTenantAccessError


def api_exception_handler(exc: Exception, context: dict[str, Any]) -> Response | None:
    if isinstance(exc, CrossTenantAccessError):
        # Never confirm that another tenant's object exists.
        return Response(
            {"code": "not_found", "message": "Not found."}, status=status.HTTP_404_NOT_FOUND
        )

    response = exception_handler(exc, context)
    if response is None:
        return None

    if isinstance(exc, ValidationError):
        body: dict[str, Any] = {
            "code": "invalid",
            "message": "Some fields are invalid.",
            "details": response.data,
        }
    elif isinstance(exc, APIException):
        detail = exc.detail
        body = {
            "code": getattr(detail, "code", None) or exc.default_code,
            "message": str(detail),
        }
    else:  # Http404 / PermissionDenied converted by DRF
        body = {"code": "error", "message": str(response.data.get("detail", ""))}
    response.data = body
    return response


class ServiceError(APIException):
    """A refusal with a stable ``code`` for clients to branch on, at any HTTP status."""

    def __init__(self, code: str, message: str, status_code: int = 400) -> None:
        self.status_code = status_code
        super().__init__(detail=message, code=code)
