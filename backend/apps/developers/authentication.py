"""DRF authentication and permissions for the public API (``Authorization: Apisecret <key>``)."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from drf_spectacular.extensions import OpenApiAuthenticationExtension
from rest_framework.authentication import BaseAuthentication, get_authorization_header
from rest_framework.exceptions import AuthenticationFailed
from rest_framework.permissions import BasePermission
from rest_framework.request import Request
from rest_framework.throttling import SimpleRateThrottle

from apps.core.tenancy import set_current_organization
from apps.developers.models import ApiKey, level_allows
from apps.developers.services import find_key

KEYWORD = b"apisecret"


@dataclass(frozen=True)
class ApiKeyPrincipal:
    """``request.user`` for API-key requests: the key, not a person."""

    key: ApiKey
    is_authenticated: bool = True
    is_anonymous: bool = False
    is_active: bool = True
    is_staff: bool = False
    is_superuser: bool = False

    @property
    def pk(self) -> int:
        return self.key.pk


class ApiKeyAuthentication(BaseAuthentication):
    def authenticate(self, request: Request) -> tuple[ApiKeyPrincipal, ApiKey] | None:
        parts = get_authorization_header(request).split()
        if not parts or parts[0].lower() != KEYWORD:
            return None
        if len(parts) != 2:
            raise AuthenticationFailed("Use the header `Authorization: Apisecret <key>`.")
        key = find_key(parts[1].decode("latin-1"))
        if key is None:
            raise AuthenticationFailed("This API key is not valid or has been revoked.")
        # Scopes every tenant query in this request to the key's organization. The tenancy
        # middleware resets the context when the request ends.
        set_current_organization(key.organization)
        request.organization = key.organization  # type: ignore[attr-defined]
        return ApiKeyPrincipal(key), key

    def authenticate_header(self, request: Request) -> str:
        return "Apisecret"


def requires_level(level: str) -> type[BasePermission]:
    class _RequiresLevel(BasePermission):
        message = f"This API key needs the {level} permission level or higher."

        def has_permission(self, request: Request, view: Any) -> bool:
            key = request.auth
            return isinstance(key, ApiKey) and level_allows(key.level, level)

    _RequiresLevel.__name__ = f"RequiresLevel_{level}"
    return _RequiresLevel


class ApiKeyRateThrottle(SimpleRateThrottle):
    """Requests per key (``DEFAULT_THROTTLE_RATES['apikey']``)."""

    scope = "apikey"

    def get_cache_key(self, request: Request, view: Any) -> str | None:
        key = request.auth
        if not isinstance(key, ApiKey):
            return None
        return self.cache_format % {"scope": self.scope, "ident": key.pk}


class ApiKeyScheme(OpenApiAuthenticationExtension):  # type: ignore[no-untyped-call]
    target_class = "apps.developers.authentication.ApiKeyAuthentication"
    name = "Apisecret"

    def get_security_definition(self, auto_schema: Any) -> dict[str, str]:
        return {
            "type": "apiKey",
            "in": "header",
            "name": "Authorization",
            "description": "`Apisecret <key>`. Create keys under Developers in the dashboard.",
        }
