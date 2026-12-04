"""Helper for writing audit-log entries."""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

from django.conf import settings

from apps.core.models import AuditLog

if TYPE_CHECKING:
    from django.db.models import Model
    from django.http import HttpRequest

    from apps.accounts.models import Organization, User


def client_ip(request: HttpRequest) -> str | None:
    """The client's IP address.

    Each trusted proxy (``TRUSTED_PROXY_COUNT``, e.g. 1 behind a load balancer) appends the address
    it saw to X-Forwarded-For, so the client is the entry that many places from the right. Entries
    further left were written by the client and are ignored: trusting them would let anyone pick
    their IP and slip past IP rules on playback.
    """
    remote = request.META.get("REMOTE_ADDR")
    hops = settings.TRUSTED_PROXY_COUNT
    if hops <= 0:
        return remote
    chain = [
        p.strip() for p in request.META.get("HTTP_X_FORWARDED_FOR", "").split(",") if p.strip()
    ]
    if not chain:
        return remote
    return chain[-hops] if len(chain) >= hops else chain[0]


def record(
    *,
    organization: Organization,
    action: str,
    actor: User | None = None,
    target: Model | None = None,
    request: HttpRequest | None = None,
    **metadata: Any,
) -> AuditLog:
    # Actions taken through the public API name the key that made them.
    prefix = getattr(getattr(request, "auth", None), "prefix", None) if request else None
    if isinstance(prefix, str) and "api_key" not in metadata:
        metadata["api_key"] = prefix
    entry = AuditLog(
        organization=organization,
        actor=actor,
        action=action,
        target_type=target._meta.label_lower if target is not None else "",
        target_id=str(target.pk) if target is not None else "",
        metadata=metadata,
        ip_address=client_ip(request) if request is not None else None,
    )
    entry.save()
    return entry
