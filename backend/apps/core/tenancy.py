"""Active-organization context.

The active organization lives in a ``ContextVar`` so it follows the request through sync and async
code (Django runs sync views in threads that copy the context). It is set by
``ActiveOrganizationMiddleware`` for dashboard requests, by the API-key authentication class for
public API requests, and by ``tenant_context()`` in Celery tasks and management commands.

``TenantManager`` reads it and fails closed: with no active organization, tenant querysets are
empty.
"""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar, Token
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from apps.accounts.models import Organization

_current_org: ContextVar[Organization | None] = ContextVar("vs_current_org", default=None)


class CrossTenantAccessError(Exception):
    """Raised when code tries to write a row that belongs to another organization."""


def get_current_organization() -> Organization | None:
    return _current_org.get()


def set_current_organization(org: Organization | None) -> Token[Organization | None]:
    return _current_org.set(org)


def reset_current_organization(token: Token[Organization | None]) -> None:
    _current_org.reset(token)


@contextmanager
def tenant_context(org: Organization | None) -> Iterator[Organization | None]:
    """Run a block with ``org`` as the active organization (``None`` = no tenant access)."""
    token = set_current_organization(org)
    try:
        yield org
    finally:
        reset_current_organization(token)
