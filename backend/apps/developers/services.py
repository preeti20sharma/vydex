"""Creating, checking and revoking API keys."""

from __future__ import annotations

import hashlib
import hmac
import secrets
from dataclasses import dataclass
from datetime import timedelta
from typing import TYPE_CHECKING

from django.utils import timezone

from apps.core import audit
from apps.developers.models import ApiKey

if TYPE_CHECKING:
    from django.http import HttpRequest

    from apps.accounts.models import Organization, User

KEY_PREFIX = "vsk_"
MAX_ACTIVE_KEYS = 50
# last_used_at is written at most this often per key, so busy keys don't write on every call.
LAST_USED_RESOLUTION = timedelta(minutes=1)


def _hash(key: str) -> str:
    return hashlib.sha256(key.encode()).hexdigest()


@dataclass(frozen=True)
class CreatedKey:
    key: ApiKey
    secret: str  # shown once


class KeyLimitError(Exception):
    pass


def create_key(
    org: Organization, name: str, level: str, user: User | None, request: HttpRequest | None = None
) -> CreatedKey:
    if ApiKey.unscoped.filter(organization=org, revoked_at__isnull=True).count() >= MAX_ACTIVE_KEYS:
        raise KeyLimitError(f"An organization can have up to {MAX_ACTIVE_KEYS} active keys.")
    prefix = secrets.token_hex(6)
    secret = f"{KEY_PREFIX}{prefix}_{secrets.token_urlsafe(32)}"
    key = ApiKey.unscoped.create(
        organization=org,
        name=name,
        level=level,
        prefix=prefix,
        key_hash=_hash(secret),
        created_by=user,
    )
    audit.record(
        organization=org,
        action="api_key.created",
        actor=user,
        target=key,
        request=request,
        name=name,
        level=level,
        prefix=prefix,
    )
    return CreatedKey(key, secret)


def revoke_key(key: ApiKey, user: User | None, request: HttpRequest | None = None) -> None:
    if key.revoked_at is not None:
        return
    key.revoked_at = timezone.now()
    key.save(update_fields=["revoked_at", "updated_at"])
    audit.record(
        organization=key.organization,
        action="api_key.revoked",
        actor=user,
        target=key,
        request=request,
        prefix=key.prefix,
    )


def find_key(secret: str) -> ApiKey | None:
    """The active key matching ``secret``, compared in constant time; None otherwise."""
    if not secret.startswith(KEY_PREFIX):
        return None
    prefix, _, rest = secret[len(KEY_PREFIX) :].partition("_")
    if not prefix or not rest or len(secret) > 200:
        return None
    key = (
        ApiKey.unscoped.select_related("organization")
        .filter(prefix=prefix, revoked_at__isnull=True, organization__is_active=True)
        .first()
    )
    if key is None or not hmac.compare_digest(key.key_hash, _hash(secret)):
        return None
    now = timezone.now()
    if key.last_used_at is None or now - key.last_used_at > LAST_USED_RESOLUTION:
        ApiKey.unscoped.filter(pk=key.pk).update(last_used_at=now)
        key.last_used_at = now
    return key
