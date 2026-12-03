"""Organization roles and what each one may do.

Views ask for a capability, never for a role, so the mapping below is the only place that decides
who can do what.
"""

from __future__ import annotations

from enum import StrEnum

from django.db import models


class Role(models.TextChoices):
    OWNER = "owner", "Owner"
    ADMIN = "admin", "Admin"
    UPLOADER = "uploader", "Uploader"
    ANALYST = "analyst", "Analyst"
    BILLING = "billing", "Billing"


class Capability(StrEnum):
    VIEW_CONTENT = "view_content"
    UPLOAD = "upload"
    EDIT_CONTENT = "edit_content"
    DELETE_CONTENT = "delete_content"
    VIEW_ANALYTICS = "view_analytics"
    MANAGE_SECURITY = "manage_security"
    MANAGE_PLAYER = "manage_player"
    MANAGE_LIVE = "manage_live"
    MANAGE_DEVELOPERS = "manage_developers"
    MANAGE_TEAM = "manage_team"
    MANAGE_BILLING = "manage_billing"
    MANAGE_ORG = "manage_org"
    DELETE_ORG = "delete_org"


_ALL = frozenset(Capability)

ROLE_CAPABILITIES: dict[str, frozenset[Capability]] = {
    Role.OWNER: _ALL,
    Role.ADMIN: _ALL - {Capability.DELETE_ORG},
    Role.UPLOADER: frozenset(
        {
            Capability.VIEW_CONTENT,
            Capability.UPLOAD,
            Capability.EDIT_CONTENT,
            Capability.MANAGE_LIVE,
        }
    ),
    Role.ANALYST: frozenset({Capability.VIEW_CONTENT, Capability.VIEW_ANALYTICS}),
    Role.BILLING: frozenset({Capability.MANAGE_BILLING}),
}


def role_has(role: str, capability: Capability) -> bool:
    return capability in ROLE_CAPABILITIES.get(role, frozenset())
