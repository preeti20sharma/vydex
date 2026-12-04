"""Webhooks: events, signing, delivery with retries, and endpoint management.

Signing follows the open Standard Webhooks scheme (https://www.standardwebhooks.com), so receivers
can use its libraries:

    webhook-id:        msg_...      same across retries of one delivery; use it to drop duplicates
    webhook-timestamp: 1767225600   Unix seconds; reject messages older than ~5 minutes
    webhook-signature: v1,<base64>  HMAC-SHA256 of "{id}.{timestamp}.{body}", keyed with the
                                    base64-decoded part of the secret after "whsec_". Several
                                    space-separated signatures are sent for a day after a rotation.

Body: ``{"hookId", "event", "time", "payload"}``. For video events the payload is the public API's
video object (``ApiVideoSerializer``).

Delivery runs on the ``default`` Celery queue: 10 s timeout, no redirects, https only (plain http
only to localhost while ``DEBUG`` is on), and never to private, loopback or link-local addresses,
checked both when the URL is saved and against the address actually connected to. A failed
attempt is retried with exponential backoff (30 s doubling to at most 6 h, with jitter) until the
delivery is 24 hours old; ``workers.maintenance.retry_failed_webhooks`` (Celery Beat, every minute)
sends the retries that are due. An endpoint that has failed every attempt for
``WEBHOOK_AUTO_DISABLE_DAYS`` is switched off and the change is audit-logged.

Later phases emit their own events with ``emit(org_id, "live:started", {...})``.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import random
import secrets
import socket
import time
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import TYPE_CHECKING, Any
from urllib.parse import urlsplit

import requests
import structlog
from django.conf import settings
from django.db import transaction
from django.db.models import F
from django.utils import timezone
from requests.adapters import HTTPAdapter
from urllib3.connection import HTTPConnection, HTTPSConnection
from urllib3.connectionpool import HTTPConnectionPool, HTTPSConnectionPool

from apps.core import audit
from apps.license.keys import decrypt_text, encrypt_text
from apps.videos.imports import is_public_ip

from .models import DeliveryStatus, Webhook, WebhookDelivery

if TYPE_CHECKING:
    from django.http import HttpRequest

    from apps.accounts.models import Organization, User

log = structlog.get_logger(__name__)

EVENTS: dict[str, str] = {
    "video:uploaded": "The source file has arrived and is queued for processing.",
    "video:processing": "Processing has started.",
    "video:ready": "Processing finished; the video can be played.",
    "video:error": "Processing failed. The payload's error says why.",
    "video:updated": "Title, description, folder, tags, params or the video id changed.",
    "video:deleted": "The video was moved to the trash; it no longer plays.",
    "poster:uploaded": "A new poster was uploaded or picked from a frame.",
    "caption:uploaded": "A caption track was uploaded or written by hand.",
    "caption:generated": "Automatic captions finished generating.",
    "live:started": "A live stream started receiving video.",
    "live:ended": "A live stream ended.",
    "live:recording_ready": "A live stream's recording is ready to play as a video.",
    "security:blocked": "A viewer or session was blocked by a security rule.",
}

SECRET_PREFIX = "whsec_"  # noqa: S105  (a prefix, not a secret)
ROTATION_GRACE = timedelta(hours=24)
RETRY_WINDOW = timedelta(hours=24)
FIRST_RETRY_SECONDS = 30
MAX_RETRY_SECONDS = 6 * 3600
# Beat claims a due delivery for this long before queueing it, so it is not queued twice.
LEASE = timedelta(minutes=5)
LOCAL_HOSTS = frozenset({"localhost", "127.0.0.1", "::1"})


class WebhookError(Exception):
    def __init__(self, code: str, message: str, status: int = 400) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status = status


class UnsafeAddress(ValueError):
    """The endpoint resolved to, or connected to, an address that is not public."""


# ----------------------------------------------------------------------------- signing


def new_secret() -> str:
    return SECRET_PREFIX + base64.b64encode(secrets.token_bytes(32)).decode()


def _secret_key(secret: str) -> bytes:
    return base64.b64decode(secret.removeprefix(SECRET_PREFIX))


def sign(secret: str, message_id: str, timestamp: int, body: bytes) -> str:
    """One ``v1,<base64>`` signature."""
    signed = f"{message_id}.{timestamp}.".encode() + body
    digest = hmac.new(_secret_key(secret), signed, hashlib.sha256).digest()
    return "v1," + base64.b64encode(digest).decode()


def verify(
    secret: str,
    headers: dict[str, str],
    body: bytes,
    *,
    tolerance: int = 300,
    now: float | None = None,
) -> bool:
    """What a receiver does: check the timestamp is recent and one signature matches."""
    lowered = {k.lower(): v for k, v in headers.items()}
    try:
        timestamp = int(lowered["webhook-timestamp"])
        message_id = lowered["webhook-id"]
        given = lowered["webhook-signature"].split()
    except (KeyError, ValueError):
        return False
    if abs((now if now is not None else time.time()) - timestamp) > tolerance:
        return False
    expected = sign(secret, message_id, timestamp, body)
    return any(hmac.compare_digest(expected, candidate) for candidate in given)


def signing_secrets(hook: Webhook, now: datetime | None = None) -> list[str]:
    """The current secret, plus the previous one during the day after a rotation."""
    now = now or timezone.now()
    keys = [decrypt_text(hook.secret_encrypted)]
    if (
        hook.previous_secret_encrypted
        and hook.previous_secret_expires_at
        and hook.previous_secret_expires_at > now
    ):
        keys.append(decrypt_text(hook.previous_secret_encrypted))
    return keys


def encode_body(payload: dict[str, Any]) -> bytes:
    return json.dumps(payload, separators=(",", ":"), ensure_ascii=False).encode()


# ----------------------------------------------------------------------------- URL safety


def _resolve(host: str, port: int) -> list[str]:
    return [str(info[4][0]) for info in socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)]


def _local_dev(host: str) -> bool:
    return bool(settings.DEBUG) and host in LOCAL_HOSTS


def check_url(url: str) -> None:
    """Refuse anything but https to a public address (http to localhost while DEBUG is on)."""
    parts = urlsplit(url)
    host = (parts.hostname or "").lower()
    if not host or parts.scheme not in {"http", "https"}:
        raise WebhookError("invalid_url", "Use a full https:// URL.")
    if parts.scheme == "http" and not _local_dev(host):
        raise WebhookError("https_required", "Webhook URLs must use https.")
    if parts.username or parts.password:
        raise WebhookError("invalid_url", "Webhook URLs can't contain a user name or password.")
    try:
        port = parts.port or (443 if parts.scheme == "https" else 80)
    except ValueError as exc:
        raise WebhookError("invalid_url", "This URL has an invalid port.") from exc
    if port not in {80, 443} and port < 1024:
        raise WebhookError("invalid_url", "Use port 443, or a port above 1023.")
    if _local_dev(host):
        return
    try:
        addresses = _resolve(host, port)
    except (socket.gaierror, UnicodeError) as exc:
        raise WebhookError("unresolvable_host", f"Could not find the server {host}.") from exc
    if not addresses or not all(is_public_ip(a) for a in addresses):
        raise WebhookError(
            "private_address", "Webhook URLs must point to a public internet address."
        )


def _check_peer(sock: Any) -> None:
    peer = sock.getpeername()[0] if sock is not None else ""
    if not peer or not is_public_ip(str(peer)):
        sock.close()
        raise UnsafeAddress("The endpoint connected to a private network address.")


class _GuardedHTTPConnection(HTTPConnection):
    def connect(self) -> None:
        super().connect()
        _check_peer(self.sock)


class _GuardedHTTPSConnection(HTTPSConnection):
    def connect(self) -> None:
        super().connect()
        _check_peer(self.sock)


class _GuardedHTTPPool(HTTPConnectionPool):
    ConnectionCls = _GuardedHTTPConnection


class _GuardedHTTPSPool(HTTPSConnectionPool):
    ConnectionCls = _GuardedHTTPSConnection


class GuardedAdapter(HTTPAdapter):
    """Checks the address actually connected to, so DNS rebinding after ``check_url`` fails."""

    def init_poolmanager(self, *args: Any, **kwargs: Any) -> None:
        super().init_poolmanager(*args, **kwargs)
        self.poolmanager.pool_classes_by_scheme = {
            "http": _GuardedHTTPPool,
            "https": _GuardedHTTPSPool,
        }


def _session(url: str) -> requests.Session:
    session = requests.Session()
    session.trust_env = False  # no proxies from the environment
    if not _local_dev((urlsplit(url).hostname or "").lower()):
        session.mount("http://", GuardedAdapter())
        session.mount("https://", GuardedAdapter())
    return session


# ----------------------------------------------------------------------------- emitting


def new_message_id() -> str:
    return f"msg_{uuid.uuid4().hex}"


def subscribers(organization_id: Any, event: str) -> list[Webhook]:
    hooks = Webhook.unscoped.filter(organization_id=organization_id, active=True)
    return [h for h in hooks if h.wants(event)]


def _body(hook: Webhook, event: str, payload: dict[str, Any], test: bool = False) -> dict:
    body: dict[str, Any] = {
        "hookId": hook.pk,
        "event": event,
        "time": int(time.time()),
        "payload": payload,
    }
    if test:
        body["test"] = True
    return body


def _enqueue(delivery_pk: int) -> None:
    from workers.webhooks import deliver

    transaction.on_commit(lambda: deliver.delay(delivery_pk))


def emit(
    organization_id: Any,
    event: str,
    payload: dict[str, Any],
    *,
    hooks: list[Webhook] | None = None,
) -> list[WebhookDelivery]:
    """Queue ``event`` for every active endpoint of the organization subscribed to it.

    Call it after the change is committed (``transaction.on_commit``), so receivers never hear
    about something that was rolled back."""
    if event not in EVENTS:
        raise ValueError(f"Unknown webhook event {event!r}")
    targets = subscribers(organization_id, event) if hooks is None else hooks
    deliveries = []
    for hook in targets:
        delivery = WebhookDelivery.unscoped.create(
            organization_id=hook.organization_id,
            webhook=hook,
            message_id=new_message_id(),
            event=event,
            payload=_body(hook, event, payload),
            next_attempt_at=timezone.now() + LEASE,
        )
        deliveries.append(delivery)
        _enqueue(delivery.pk)
    return deliveries


def video_payload(video_pk: int, fallback: dict[str, Any] | None = None) -> dict[str, Any] | None:
    from apps.core.tenancy import tenant_context
    from apps.videos.models import Video
    from apps.videos.public_serializers import ApiVideoSerializer

    video = (
        Video.unscoped.select_related("organization", "folder", "poster")
        .prefetch_related("tags")
        .filter(pk=video_pk)
        .first()
    )
    if video is None:
        return dict(fallback) if fallback else None
    with tenant_context(video.organization):
        return dict(ApiVideoSerializer(video).data)


def emit_video(
    organization_id: Any,
    video_pk: int,
    event: str,
    *,
    extra: dict[str, Any] | None = None,
    fallback: dict[str, Any] | None = None,
) -> list[WebhookDelivery]:
    """Emit a video event with the video as it is now (skips the work when nobody listens)."""
    hooks = subscribers(organization_id, event)
    if not hooks:
        return []
    payload = video_payload(video_pk, fallback)
    if payload is None:
        return []
    payload.update(extra or {})
    return emit(organization_id, event, payload, hooks=hooks)


# ----------------------------------------------------------------------------- delivering


@dataclass
class Outcome:
    ok: bool
    code: int | None = None
    body: str = ""
    error: str = ""
    duration_ms: int = 0


def retry_delay(attempts: int) -> float:
    """Seconds before the next try after ``attempts`` failed ones: 30 s, 1 m, 2 m ... 6 h."""
    base = min(FIRST_RETRY_SECONDS * 2 ** max(0, attempts - 1), MAX_RETRY_SECONDS)
    return float(base * random.uniform(0.9, 1.1))  # noqa: S311  (jitter, not security)


def send(url: str, headers: dict[str, str], body: bytes) -> Outcome:
    limit = WebhookDelivery.RESPONSE_BODY_LIMIT
    started = time.monotonic()
    try:
        check_url(url)
        with _session(url) as session:
            response = session.post(
                url,
                data=body,
                headers=headers,
                timeout=settings.WEBHOOK_TIMEOUT,
                allow_redirects=False,
                stream=True,
            )
            chunks: list[bytes] = []
            size = 0
            for chunk in response.iter_content(1024):
                chunks.append(chunk)
                size += len(chunk)
                if size > limit:
                    break
            response.close()
    except WebhookError as exc:
        return Outcome(False, error=exc.message, duration_ms=_ms(started))
    except UnsafeAddress as exc:
        return Outcome(False, error=str(exc), duration_ms=_ms(started))
    except requests.Timeout:
        return Outcome(False, error="Timed out.", duration_ms=_ms(started))
    except Exception as exc:  # connection refused, TLS, DNS, a guarded-address refusal
        cause = exc
        while cause.__context__ is not None and not isinstance(cause, UnsafeAddress):
            cause = cause.__context__  # type: ignore[assignment]
        message = str(cause) if isinstance(cause, UnsafeAddress) else type(exc).__name__
        return Outcome(False, error=f"Could not connect: {message}"[:300], duration_ms=_ms(started))
    text = b"".join(chunks)[:limit].decode("utf-8", errors="replace")
    ok = 200 <= response.status_code < 300
    return Outcome(ok, response.status_code, text, duration_ms=_ms(started))


def _ms(started: float) -> int:
    return int((time.monotonic() - started) * 1000)


def attempt(delivery_pk: int, *, now: datetime | None = None) -> WebhookDelivery | None:
    """Try one delivery once and record the result, scheduling a retry if one is still due."""
    delivery = WebhookDelivery.unscoped.select_related("webhook").filter(pk=delivery_pk).first()
    if delivery is None or delivery.status != DeliveryStatus.PENDING:
        return delivery
    hook = delivery.webhook
    now = now or timezone.now()
    if not hook.active and not delivery.is_test:
        delivery.status = DeliveryStatus.FAILED
        delivery.error = "The endpoint is disabled."
        delivery.next_attempt_at = None
        delivery.save(update_fields=["status", "error", "next_attempt_at", "updated_at"])
        return delivery
    # Claim this attempt; a concurrent run of the same delivery stops here.
    claimed = WebhookDelivery.unscoped.filter(
        pk=delivery.pk, status=DeliveryStatus.PENDING, attempts=delivery.attempts
    ).update(attempts=F("attempts") + 1, last_attempt_at=now)
    if not claimed:
        return delivery
    delivery.attempts += 1
    delivery.last_attempt_at = now

    body = encode_body(delivery.payload)
    timestamp = int(time.time())
    headers = {
        "Content-Type": "application/json",
        "User-Agent": f"{settings.BRAND_DISPLAY_NAME}-Webhooks/1.0",
        "webhook-id": delivery.message_id,
        "webhook-timestamp": str(timestamp),
        "webhook-signature": " ".join(
            sign(s, delivery.message_id, timestamp, body) for s in signing_secrets(hook, now)
        ),
    }
    outcome = send(hook.url, headers, body)
    delivery.response_code = outcome.code
    delivery.response_body = outcome.body
    delivery.error = outcome.error
    delivery.duration_ms = outcome.duration_ms
    if outcome.ok:
        delivery.status = DeliveryStatus.SUCCEEDED
        delivery.next_attempt_at = None
    else:
        delay = timedelta(seconds=retry_delay(delivery.attempts))
        if delivery.is_test or now + delay > delivery.created_at + RETRY_WINDOW:
            delivery.status = DeliveryStatus.FAILED
            delivery.next_attempt_at = None
        else:
            delivery.next_attempt_at = now + delay
    delivery.save(
        update_fields=[
            "status",
            "response_code",
            "response_body",
            "error",
            "duration_ms",
            "next_attempt_at",
            "updated_at",
        ]
    )
    if not delivery.is_test:
        _record_health(hook, outcome.ok, now)
    log.info(
        "webhook.attempt",
        delivery=delivery.pk,
        hook=hook.pk,
        webhook_event=delivery.event,
        ok=outcome.ok,
        code=outcome.code,
        attempts=delivery.attempts,
    )
    return delivery


def _record_health(hook: Webhook, ok: bool, now: datetime) -> None:
    rows = Webhook.unscoped.filter(pk=hook.pk)
    if ok:
        rows.update(consecutive_failures=0, failing_since=None, last_success_at=now)
        return
    rows.update(consecutive_failures=F("consecutive_failures") + 1, last_failure_at=now)
    rows.filter(failing_since__isnull=True).update(failing_since=now)
    hook.refresh_from_db()
    days = settings.WEBHOOK_AUTO_DISABLE_DAYS
    if (
        hook.active
        and hook.failing_since is not None
        and hook.failing_since <= now - timedelta(days=days)
        and hook.consecutive_failures >= settings.WEBHOOK_AUTO_DISABLE_MIN_FAILURES
    ):
        disable(hook, f"Every delivery failed for {days} days.", now)


def disable(hook: Webhook, reason: str, now: datetime | None = None) -> None:
    hook.active = False
    hook.disabled_at = now or timezone.now()
    hook.disabled_reason = reason[:200]
    hook.save(update_fields=["active", "disabled_at", "disabled_reason", "updated_at"])
    audit.record(
        organization=hook.organization,
        action="webhook.auto_disabled",
        target=hook,
        url=hook.url,
        reason=reason,
        failures=hook.consecutive_failures,
    )
    log.warning("webhook.auto_disabled", hook=hook.pk, failures=hook.consecutive_failures)


def queue_due(now: datetime | None = None, limit: int = 500) -> int:
    """Celery Beat: queue every pending delivery whose next attempt is due."""
    now = now or timezone.now()
    due = list(
        WebhookDelivery.unscoped.filter(
            status=DeliveryStatus.PENDING, next_attempt_at__lte=now
        ).values_list("pk", "next_attempt_at")[:limit]
    )
    from workers.webhooks import deliver

    queued = 0
    for pk, when in due:
        # Push the time forward first, so the next Beat tick does not queue it again.
        if WebhookDelivery.unscoped.filter(pk=pk, next_attempt_at=when).update(
            next_attempt_at=now + LEASE
        ):
            deliver.delay(pk)
            queued += 1
    return queued


# ----------------------------------------------------------------------------- management


def _clean_events(events: Any) -> list[str]:
    if not isinstance(events, list) or not events:
        raise WebhookError("invalid_events", "Pick at least one event.")
    unknown = [e for e in events if e not in EVENTS]
    if unknown:
        raise WebhookError("invalid_events", f"Unknown event: {unknown[0]}.")
    return [e for e in EVENTS if e in set(events)]


def create_webhook(
    org: Organization,
    *,
    url: str,
    events: Any,
    description: str = "",
    user: User | None = None,
    request: HttpRequest | None = None,
    via: str = "dashboard",
) -> tuple[Webhook, str]:
    """Returns the endpoint and its signing secret, which is shown only now."""
    if Webhook.unscoped.filter(organization=org).count() >= Webhook.MAX_PER_ORG:
        raise WebhookError(
            "webhook_limit", f"An organization can have up to {Webhook.MAX_PER_ORG} webhooks.", 409
        )
    check_url(url)
    secret = new_secret()
    hook = Webhook.unscoped.create(
        organization=org,
        url=url,
        events=_clean_events(events),
        description=description.strip()[:255],
        secret_encrypted=encrypt_text(secret),
        created_by=user,
    )
    audit.record(
        organization=org,
        action="webhook.created",
        actor=user,
        target=hook,
        request=request,
        url=url,
        events=hook.events,
        via=via,
    )
    return hook, secret


def update_webhook(
    hook: Webhook,
    data: dict[str, Any],
    user: User | None = None,
    request: HttpRequest | None = None,
) -> Webhook:
    changed: list[str] = []
    if "url" in data and data["url"] != hook.url:
        check_url(data["url"])
        hook.url = data["url"]
        changed.append("url")
    if "events" in data:
        hook.events = _clean_events(data["events"])
        changed.append("events")
    if "description" in data:
        hook.description = str(data["description"]).strip()[:255]
        changed.append("description")
    if "active" in data and bool(data["active"]) != hook.active:
        hook.active = bool(data["active"])
        changed.append("active")
        if hook.active:  # switched back on: start counting failures again
            hook.disabled_at = None
            hook.disabled_reason = ""
            hook.consecutive_failures = 0
            hook.failing_since = None
    hook.save()
    if changed:
        audit.record(
            organization=hook.organization,
            action="webhook.updated",
            actor=user,
            target=hook,
            request=request,
            fields=changed,
        )
    return hook


def rotate_secret(
    hook: Webhook, user: User | None = None, request: HttpRequest | None = None
) -> str:
    """A new secret; the old one keeps signing (as a second signature) for 24 hours."""
    secret = new_secret()
    hook.previous_secret_encrypted = hook.secret_encrypted
    hook.previous_secret_expires_at = timezone.now() + ROTATION_GRACE
    hook.secret_encrypted = encrypt_text(secret)
    hook.save(
        update_fields=[
            "previous_secret_encrypted",
            "previous_secret_expires_at",
            "secret_encrypted",
            "updated_at",
        ]
    )
    audit.record(
        organization=hook.organization,
        action="webhook.secret_rotated",
        actor=user,
        target=hook,
        request=request,
    )
    return secret


def delete_webhook(
    hook: Webhook,
    user: User | None = None,
    request: HttpRequest | None = None,
    via: str = "dashboard",
) -> None:
    audit.record(
        organization=hook.organization,
        action="webhook.deleted",
        actor=user,
        target=hook,
        request=request,
        url=hook.url,
        via=via,
    )
    hook.delete()


SAMPLE_VIDEO = {
    "id": "0123456789abcdef0123456789abcdef",
    "title": "Sample video",
    "description": "",
    "status": "ready",
    "progress": 100,
    "upload_time": 1767225600,
    "length": 42.0,
    "tags": ["sample"],
    "totalSizeMb": 61.5,
    "originalSizeMb": 24.2,
    "posters": [],
    "folderId": None,
    "folderPath": [],
    "error": None,
}


def send_test(hook: Webhook, event: str = "video:ready") -> WebhookDelivery:
    """Send a sample event now (marked ``"test": true``) and return the result. Not retried."""
    if event not in EVENTS:
        raise WebhookError("invalid_events", f"Unknown event: {event}.")
    delivery = WebhookDelivery.unscoped.create(
        organization_id=hook.organization_id,
        webhook=hook,
        message_id=new_message_id(),
        event=event,
        payload=_body(hook, event, dict(SAMPLE_VIDEO), test=True),
        is_test=True,
    )
    return attempt(delivery.pk) or delivery


def retry_delivery(delivery: WebhookDelivery) -> WebhookDelivery:
    """Try this delivery again now, with the same ``webhook-id``."""
    if delivery.status == DeliveryStatus.SUCCEEDED:
        raise WebhookError("already_delivered", "This delivery already succeeded. Replay it.", 409)
    WebhookDelivery.unscoped.filter(pk=delivery.pk).update(
        status=DeliveryStatus.PENDING, next_attempt_at=None
    )
    result = attempt(delivery.pk)
    assert result is not None  # noqa: S101  (it exists: we just updated it)
    return result


def replay_delivery(delivery: WebhookDelivery) -> WebhookDelivery:
    """Send the same body again as a new message (a new ``webhook-id``)."""
    copy = WebhookDelivery.unscoped.create(
        organization_id=delivery.organization_id,
        webhook=delivery.webhook,
        message_id=new_message_id(),
        event=delivery.event,
        payload=delivery.payload,
        is_test=delivery.is_test,
        replay_of=delivery,
    )
    return attempt(copy.pk) or copy
