"""Base view and schema helpers for the public REST API (``/v1/``).

Every public endpoint extends ``PublicApiView``, which brings:

* ``Authorization: Apisecret <key>`` authentication, scoping every query to the key's organization;
* a key level per HTTP method (``levels``): viewer < otpCreator < uploader < editor;
* the per-key token bucket and its ``X-RateLimit-*`` headers (``apps.developers.ratelimit``);
* ``Idempotency-Key`` handling for the methods in ``idempotent_methods``;
* usage metering per key per day (``apps.developers.usage``).
"""

from __future__ import annotations

from collections.abc import Callable, Iterable
from typing import Any, NoReturn

from django.core.exceptions import PermissionDenied
from django.http import Http404
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiExample, OpenApiParameter, OpenApiResponse, extend_schema
from rest_framework import exceptions, serializers
from rest_framework.permissions import BasePermission
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from . import idempotency, usage
from .authentication import ApiKeyAuthentication, requires_level
from .models import ApiKey, ApiKeyLevel
from .ratelimit import TokenBucketThrottle

VIEWER = ApiKeyLevel.VIEWER
OTP_CREATOR = ApiKeyLevel.OTP_CREATOR
UPLOADER = ApiKeyLevel.UPLOADER
EDITOR = ApiKeyLevel.EDITOR

_LEVEL_PERMISSIONS: dict[str, type[BasePermission]] = {
    level: requires_level(level) for level in ApiKeyLevel
}


class PublicApiView(APIView):
    authentication_classes = [ApiKeyAuthentication]
    throttle_classes = [TokenBucketThrottle]
    rate_scope = "default"
    # HTTP method -> the lowest key level allowed. Unlisted methods need ``editor``; GET, HEAD and
    # OPTIONS default to ``viewer``.
    levels: dict[str, str] = {}
    idempotent_methods: frozenset[str] = frozenset()

    def get_permissions(self) -> list[BasePermission]:
        method = self.request.method or "GET"
        if method in {"HEAD", "OPTIONS"}:
            method = "GET"
        default = VIEWER if method == "GET" else EDITOR
        return [_LEVEL_PERMISSIONS[self.levels.get(method, default)]()]

    def throttled(self, request: Request, wait: float | None) -> NoReturn:
        seconds = int(wait or 1)
        raise exceptions.Throttled(
            wait=seconds,
            detail=f"Too many requests for this API key. Retry in {seconds} s.",
            code="rate_limited",
        )

    def initial(self, request: Request, *args: Any, **kwargs: Any) -> None:
        self._idempotency: idempotency.Claim | None = None
        super().initial(request, *args, **kwargs)
        key = request.auth
        if request.method in self.idempotent_methods and isinstance(key, ApiKey):
            self._idempotency = idempotency.begin(request, key.pk)

    def handle_exception(self, exc: Exception) -> Response:
        if isinstance(exc, idempotency.Replay):
            return exc.response
        if not isinstance(exc, exceptions.APIException | Http404 | PermissionDenied):
            # About to become a 500: free the Idempotency-Key and count the error.
            claim = getattr(self, "_idempotency", None)
            if claim is not None:
                idempotency.release(claim)
                self._idempotency = None
            key = getattr(self.request, "_auth", None)
            if isinstance(key, ApiKey):
                usage.record(key, 500)
        return super().handle_exception(exc)

    def finalize_response(
        self, request: Request, response: Response, *args: Any, **kwargs: Any
    ) -> Response:
        response = super().finalize_response(request, response, *args, **kwargs)
        decision = getattr(request, "_ratelimit", None)
        if decision is not None:
            for name, value in decision.headers().items():
                response[name] = value
        claim = getattr(self, "_idempotency", None)
        if claim is not None and not response.has_header("Idempotent-Replayed"):
            idempotency.finish(claim, response)
            self._idempotency = None
        key = getattr(request, "_auth", None)
        if isinstance(key, ApiKey):
            usage.record(key, response.status_code)
        return response


# ----------------------------------------------------------------------------- schema helpers


class ApiErrorSerializer(serializers.Serializer):
    code = serializers.CharField(help_text="Stable, machine-readable reason, e.g. `not_found`.")
    message = serializers.CharField(help_text="A sentence you can show to a person.")
    details = serializers.JSONField(
        required=False, help_text="Per-field problems, for `code: invalid` only."
    )


_ERRORS = {
    400: ("Invalid request", "invalid", "Some fields are invalid."),
    401: ("Missing or unknown key", "not_authenticated", "Authentication credentials were not provided."),
    402: ("Plan limit reached", "storage_limit", "This file is larger than your remaining storage. Free up space or upgrade."),
    403: ("Key level too low", "permission_denied", "This API key needs the editor permission level or higher."),
    404: ("Not found, or owned by another organization", "not_found", "Not found."),
    409: ("Conflict", "idempotency_in_progress", "A request with this Idempotency-Key is still being processed."),
    422: ("Idempotency-Key reused with a different request", "idempotency_mismatch", "This Idempotency-Key was already used with a different request."),
    429: ("Rate limited; see Retry-After", "rate_limited", "Too many requests for this API key. Retry in 2 s."),
}  # fmt: skip

IDEMPOTENCY_PARAMETER = OpenApiParameter(
    "Idempotency-Key",
    OpenApiTypes.STR,
    OpenApiParameter.HEADER,
    required=False,
    description=(
        "Any unique string up to 255 characters (a UUID works). Retrying with the same key "
        "within 24 hours returns the first response with `Idempotent-Replayed: true` instead "
        "of creating a second object."
    ),
)


def _error_response(status: int) -> OpenApiResponse:
    description, code, message = _ERRORS[status]
    return OpenApiResponse(
        ApiErrorSerializer,
        description=description,
        examples=[
            OpenApiExample(
                code,
                value={"code": code, "message": message},
                response_only=True,
                status_codes=[str(status)],
            )
        ],
    )


def public_schema(
    *,
    tag: str,
    summary: str,
    level: str,
    responses: dict[int, Any] | Any,
    description: str = "",
    request: Any = None,
    parameters: Iterable[OpenApiParameter] = (),
    examples: Iterable[OpenApiExample] = (),
    errors: Iterable[int] = (),
    idempotent: bool = False,
    operation_id: str | None = None,
) -> Callable[[Any], Any]:
    """``extend_schema`` for a public endpoint: tag, key level, standard error responses."""
    if not isinstance(responses, dict):
        responses = {200: responses}
    statuses = {401, 403, 429, *errors}
    if idempotent:
        statuses |= {409, 422}
    all_responses = {**responses, **{s: _error_response(s) for s in sorted(statuses)}}
    params = [*parameters, *([IDEMPOTENCY_PARAMETER] if idempotent else [])]
    text = f"**Key level:** `{level}` or higher.\n\n{description}".strip()
    return extend_schema(
        tags=[tag],
        summary=summary,
        description=text,
        request=request,
        responses=all_responses,
        parameters=params or None,
        examples=list(examples) or None,
        operation_id=operation_id,
    )
