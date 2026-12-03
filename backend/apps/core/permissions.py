"""DRF permission classes for organization roles."""

from __future__ import annotations

from typing import Any

from rest_framework.permissions import BasePermission
from rest_framework.request import Request

from apps.core.roles import Capability, role_has


class HasActiveOrganization(BasePermission):
    message = "No active organization. Pick one with the X-Organization header."

    def has_permission(self, request: Request, view: Any) -> bool:
        return getattr(request, "organization", None) is not None


def requires(*capabilities: Capability) -> type[BasePermission]:
    """Permission class requiring an active membership whose role grants every capability.

    Usage: ``permission_classes = [IsAuthenticated, requires(Capability.UPLOAD)]``
    """

    class _RequiresCapability(BasePermission):
        message = "Your role does not allow this action."

        def has_permission(self, request: Request, view: Any) -> bool:
            membership = getattr(request, "membership", None)
            if membership is None:
                return False
            return all(role_has(membership.role, cap) for cap in capabilities)

    _RequiresCapability.__name__ = "Requires_" + "_".join(c.value for c in capabilities)
    return _RequiresCapability
