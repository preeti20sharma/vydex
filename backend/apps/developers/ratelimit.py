"""Per-key token bucket for the public API.

Each API key has one bucket per scope (``API_RATE_LIMITS``): it holds up to ``burst`` tokens and
refills at ``rate`` tokens a minute. A request takes one token; with none left it gets 429 and a
``Retry-After``. Every response carries:

    X-RateLimit-Limit      the bucket size (burst)
    X-RateLimit-Remaining  whole tokens left after this request
    X-RateLimit-Reset      seconds until the bucket is full again

With Redis (production) the bucket is one hash updated by a Lua script, so concurrent requests on
any number of servers can't overspend it, and the clock is Redis's own. Other cache backends (the
in-memory one in tests and single-process development) use a lock around get and set, which is
exact within one process.
"""

from __future__ import annotations

import math
import threading
import time
from dataclasses import dataclass
from typing import Any

from django.conf import settings
from django.core.cache import cache
from rest_framework.request import Request
from rest_framework.throttling import BaseThrottle

LUA = """
local key = KEYS[1]
local rate = tonumber(ARGV[1])
local burst = tonumber(ARGV[2])
local t = redis.call('TIME')
local now = tonumber(t[1]) + tonumber(t[2]) / 1000000
local state = redis.call('HMGET', key, 'tokens', 'ts')
local tokens = tonumber(state[1])
local ts = tonumber(state[2])
if tokens == nil or ts == nil then
  tokens = burst
  ts = now
end
tokens = math.min(burst, tokens + math.max(0, now - ts) * rate)
local allowed = 0
if tokens >= 1 then
  tokens = tokens - 1
  allowed = 1
end
redis.call('HSET', key, 'tokens', tostring(tokens), 'ts', tostring(now))
redis.call('PEXPIRE', key, math.ceil(burst / rate * 1000) + 1000)
return {allowed, tostring(tokens)}
"""

_lock = threading.Lock()
_script: Any = None


@dataclass(frozen=True)
class Decision:
    allowed: bool
    limit: int
    remaining: int
    reset: int  # seconds until full
    retry_after: int  # seconds until one token (0 when allowed)

    def headers(self) -> dict[str, str]:
        return {
            "X-RateLimit-Limit": str(self.limit),
            "X-RateLimit-Remaining": str(self.remaining),
            "X-RateLimit-Reset": str(self.reset),
        }


def limits(scope: str) -> tuple[float, int]:
    """``(tokens per second, burst)`` for a scope."""
    config = settings.API_RATE_LIMITS.get(scope) or settings.API_RATE_LIMITS["default"]
    return max(float(config["rate"]) / 60.0, 1e-6), max(1, int(config["burst"]))


def _redis() -> Any | None:
    try:
        from django_redis.cache import RedisCache
    except ImportError:  # pragma: no cover
        return None
    if not isinstance(cache, RedisCache) and not isinstance(
        getattr(cache, "_wrapped", None), RedisCache
    ):
        return None
    from django_redis import get_redis_connection

    return get_redis_connection("default")


def _take_redis(client: Any, key: str, rate: float, burst: int) -> tuple[bool, float]:
    global _script
    if _script is None:
        _script = client.register_script(LUA)
    allowed, tokens = _script(keys=[key], args=[rate, burst], client=client)
    return bool(int(allowed)), float(tokens)


def _take_local(key: str, rate: float, burst: int, now: float) -> tuple[bool, float]:
    with _lock:
        state = cache.get(key)
        tokens, ts = (float(burst), now) if state is None else state
        tokens = min(float(burst), tokens + max(0.0, now - ts) * rate)
        allowed = tokens >= 1
        if allowed:
            tokens -= 1
        cache.set(key, (tokens, now), timeout=math.ceil(burst / rate) + 1)
    return allowed, tokens


def take(identity: str, scope: str = "default", now: float | None = None) -> Decision:
    rate, burst = limits(scope)
    key = cache.make_key(f"ratelimit:{scope}:{identity}")
    client = _redis()
    if client is not None:
        allowed, tokens = _take_redis(client, key, rate, burst)
    else:
        allowed, tokens = _take_local(key, rate, burst, time.time() if now is None else now)
    return Decision(
        allowed=allowed,
        limit=burst,
        remaining=max(0, math.floor(tokens)),
        reset=math.ceil((burst - tokens) / rate),
        retry_after=0 if allowed else max(1, math.ceil((1 - tokens) / rate)),
    )


class TokenBucketThrottle(BaseThrottle):
    """DRF throttle over ``take``. The view's ``rate_scope`` picks the bucket (default
    ``default``). The decision is kept on the request so the response can carry the headers."""

    def __init__(self) -> None:
        self.decision: Decision | None = None

    def allow_request(self, request: Request, view: Any) -> bool:
        from apps.developers.models import ApiKey

        key = request.auth
        if not isinstance(key, ApiKey):
            return True
        scope = getattr(view, "rate_scope", "default")
        self.decision = take(str(key.pk), scope)
        request._ratelimit = self.decision  # type: ignore[attr-defined]
        return self.decision.allowed

    def wait(self) -> float | None:
        return float(self.decision.retry_after) if self.decision else None
