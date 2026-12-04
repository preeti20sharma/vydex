"""``Idempotency-Key`` for public API requests that create things.

The first request with a key runs and its response (any status below 500) is stored for 24 hours
(``IDEMPOTENCY_TTL``) under (API key, Idempotency-Key). Sending the same key again:

* same method, path and body: the stored response comes back with ``Idempotent-Replayed: true``;
* a different method, path or body: 422 ``idempotency_mismatch``;
* while the first request is still running: 409 ``idempotency_in_progress``.

A 5xx response is not stored, so the request can be retried with the same key. Entries live in
the cache (Redis): ``cache.add`` makes claiming a key atomic.
"""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass
from typing import Any

from django.conf import settings
from django.core.cache import cache
from rest_framework.request import Request
from rest_framework.response import Response

from apps.core.exceptions import ServiceError

HEADER = "Idempotency-Key"
MAX_KEY_LENGTH = 255
IN_FLIGHT_SECONDS = 5 * 60


@dataclass
class Claim:
    cache_key: str
    fingerprint: str


class Replay(Exception):
    def __init__(self, response: Response) -> None:
        self.response = response


def _plain(value: Any) -> Any:
    if hasattr(value, "lists"):  # QueryDict / MultiValueDict
        return {k: [_plain(v) for v in vs] for k, vs in value.lists()}
    if isinstance(value, dict):
        return {str(k): _plain(v) for k, v in value.items()}
    if isinstance(value, list | tuple):
        return [_plain(v) for v in value]
    if hasattr(value, "read") and hasattr(value, "size"):  # an uploaded file
        return {"file": getattr(value, "name", ""), "size": value.size}
    return value


def fingerprint(request: Request) -> str:
    """Method, full path and the parsed body: a re-sent multipart body with a new boundary still
    matches."""
    data = _plain(request.data)
    files = _plain(request.FILES) if request.FILES else {}
    raw = json.dumps(
        [request.method, request.get_full_path(), data, files], sort_keys=True, default=str
    )
    return hashlib.sha256(raw.encode()).hexdigest()


def begin(request: Request, api_key_pk: int) -> Claim | None:
    """Claim the request's key, or raise ``Replay`` / a refusal. None when no key was sent."""
    given = request.headers.get(HEADER, "")
    if not given:
        return None
    if len(given) > MAX_KEY_LENGTH:
        raise ServiceError(
            "invalid_idempotency_key", f"{HEADER} can be up to {MAX_KEY_LENGTH} characters."
        )
    digest = hashlib.sha256(given.encode()).hexdigest()
    claim = Claim(f"idempotency:{api_key_pk}:{digest}", fingerprint(request))
    if cache.add(claim.cache_key, {"state": "running", "fp": claim.fingerprint}, IN_FLIGHT_SECONDS):
        return claim
    stored = cache.get(claim.cache_key)
    if stored is None:  # expired between add and get: take it now
        cache.set(claim.cache_key, {"state": "running", "fp": claim.fingerprint}, IN_FLIGHT_SECONDS)
        return claim
    if stored.get("fp") != claim.fingerprint:
        raise ServiceError(
            "idempotency_mismatch",
            f"This {HEADER} was already used with a different request.",
            422,
        )
    if stored.get("state") == "running":
        raise ServiceError(
            "idempotency_in_progress",
            f"A request with this {HEADER} is still being processed. Try again shortly.",
            409,
        )
    response = Response(stored["body"], status=stored["status"])
    for name, value in stored.get("headers", {}).items():
        response[name] = value
    response["Idempotent-Replayed"] = "true"
    raise Replay(response)


def finish(claim: Claim, response: Response) -> None:
    if response.status_code >= 500:
        release(claim)
        return
    headers = {k: v for k, v in response.items() if k.lower() in {"location"}}
    cache.set(
        claim.cache_key,
        {
            "state": "done",
            "fp": claim.fingerprint,
            "status": response.status_code,
            "body": response.data,
            "headers": headers,
        },
        settings.IDEMPOTENCY_TTL,
    )


def release(claim: Claim) -> None:
    cache.delete(claim.cache_key)
