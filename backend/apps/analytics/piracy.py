"""Piracy and abuse rules, scoring, and blocking.

**Rules** (``RULES``) fire in three places:

* inline when a session starts (``apps.playback.sessions``): a blocked userId or IP, the
  concurrent-session limit, a non-whitelisted origin, an OTP reused by a second viewer;
* inline on heartbeats: client signals (devtools, ``navigator.webdriver``, a headless browser,
  no encrypted-media support) and too many live sessions for one userId;
* in ``workers.analytics.run_piracy_rules`` (Celery Beat, every ``PIRACY_RULES_MINUTES``) over
  recent events: too many IPs or countries per userId in 24 hours, repeated license failures,
  manifests fetched without a license request, and watch-time rules.

Each hit is stored as a ``PiracyFinding`` with its evidence. ``dedupe_key`` keeps a rule from
recording the same thing twice (once per session, or per hour or day for per-user rules).

**Scoring.** A finding is worth its rule's weight (``PiracySettings.weights`` overrides
``RULES``). A viewer's score is the sum over the period, with each rule counted at most
``REPEAT_CAP`` times so one noisy rule cannot dominate; a session's severity is the sum of its
distinct rules. The organization's thresholds turn a score into a priority: none, low, medium
or high.

**Blocking.** ``BlockedEntity`` rows (a userId or an IP address) are refused at session start
with ``blocked``, and a running session is stopped at its next heartbeat. Blocks come from the
dashboard, from auto-block (off by default: when a viewer reaches the configured priority) and
from watch-time rules with auto-block on. Every block is audit-logged and emits the
``security:blocked`` webhook.
"""

from __future__ import annotations

import ipaddress
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from typing import TYPE_CHECKING, Any

import structlog
from django.core.cache import cache
from django.db import IntegrityError, transaction
from django.db.models import Q
from django.utils import timezone

from apps.core import audit
from apps.core.exceptions import ServiceError

from . import ingest, liveness, useragent
from .models import (
    BlockedEntity,
    PiracyFinding,
    PiracySettings,
    Priority,
    ViewerAction,
    WatchTimeRule,
)
from .store import Filters, get_store
from .store.base import viewer_key

if TYPE_CHECKING:
    from django.http import HttpRequest

    from apps.accounts.models import Organization, User

log = structlog.get_logger(__name__)


@dataclass(frozen=True)
class Rule:
    label: str
    weight: int
    description: str


RULES: dict[str, Rule] = {
    "concurrent_sessions": Rule(
        "Too many concurrent sessions",
        30,
        "One userId played on more devices at once than the sharing limit (credential sharing).",
    ),
    "many_ips": Rule(
        "Many IP addresses",
        25,
        "One userId started sessions from more IP addresses in 24 hours than the limit.",
    ),
    "many_countries": Rule(
        "Many countries",
        30,
        "One userId started sessions from more countries in 24 hours than the limit.",
    ),
    "bad_origin": Rule(
        "Non-whitelisted site",
        20,
        "Playback was attempted from a website that is not on the whitelist.",
    ),
    "otp_reuse": Rule(
        "OTP reused",
        25,
        "An OTP already bound to one viewer was used by another browser or network.",
    ),
    "devtools": Rule("Developer tools open", 10, "The browser's developer tools were open."),
    "webdriver": Rule(
        "Browser automation", 35, "navigator.webdriver was set: the browser is being automated."
    ),
    "headless": Rule("Headless browser", 35, "The player ran in a headless browser."),
    "no_eme": Rule(
        "No encrypted media",
        10,
        "The browser has no encrypted-media (EME) support, common in capture tools.",
    ),
    "license_failures": Rule(
        "Repeated license failures",
        20,
        "A session made many key requests that were refused.",
    ),
    "manifest_without_license": Rule(
        "Manifest without license",
        20,
        "A session fetched the manifest but never asked for a key, as stream rippers do.",
    ),
    "watch_time": Rule(
        "Watch-time rule exceeded",
        40,
        "A userId watched a course for longer than its watch-time rule allows.",
    ),
    "concurrent_limit": Rule(
        "Concurrent limit reached",
        15,
        "A session was refused because the userId already played on the maximum devices.",
    ),
    "blocked_entity": Rule(
        "Blocked viewer tried to play",
        5,
        "A blocked userId or IP address tried to start playback.",
    ),
}

# Session refusals that are piracy evidence (others, like country rules, are policy).
REFUSAL_RULES = {
    "domain_not_allowed": "bad_origin",
    "domain_unknown": "bad_origin",
    "org_domain_not_allowed": "bad_origin",
    "otp_reused": "otp_reuse",
    "blocked": "blocked_entity",
    "concurrent_limit": "concurrent_limit",
}
CLIENT_SIGNAL_RULES = ("devtools", "webdriver", "headless", "no_eme")
REPEAT_CAP = 3
SCORE_DAYS = 30
PRIORITY_RANK = {Priority.NONE: 0, Priority.LOW: 1, Priority.MEDIUM: 2, Priority.HIGH: 3}
CONFIG_CACHE_SECONDS = 60
BLOCK_CHECK_SECONDS = 60
SPREAD_WINDOW = timedelta(hours=24)
LICENSE_WINDOW = timedelta(minutes=30)
ORPHAN_MIN_AGE = timedelta(minutes=5)
ORPHAN_WINDOW = timedelta(hours=2)


def bad(code: str, message: str, status: int = 400) -> ServiceError:
    return ServiceError(code, message, status)


# ============================================================================= settings


@dataclass(frozen=True)
class Config:
    low: int = 10
    medium: int = 40
    high: int = 80
    weights: dict[str, int] = field(default_factory=dict)
    sharing_sessions: int = 3
    sharing_ips: int = 5
    sharing_countries: int = 2
    license_failures: int = 5
    auto_block: bool = False
    auto_block_priority: str = Priority.HIGH
    auto_block_ip: bool = False
    auto_block_hours: int = 24
    concurrent_limit: int | None = None

    def weight(self, rule: str) -> int:
        return int(self.weights.get(rule, RULES[rule].weight if rule in RULES else 0))

    def priority(self, score: int) -> str:
        if score >= self.high:
            return Priority.HIGH
        if score >= self.medium:
            return Priority.MEDIUM
        if score >= self.low and score > 0:
            return Priority.LOW
        return Priority.NONE


def _config_key(org_id: Any) -> str:
    return f"piracy-config:{org_id}"


def settings_row(org: Organization) -> PiracySettings:
    row, _ = PiracySettings.unscoped.get_or_create(organization=org)
    return row


def config_for(org_id: Any) -> Config:
    cached = cache.get(_config_key(org_id))
    if isinstance(cached, Config):
        return cached
    row = PiracySettings.unscoped.filter(organization_id=org_id).first()
    config = Config() if row is None else _config(row)
    cache.set(_config_key(org_id), config, timeout=CONFIG_CACHE_SECONDS)
    return config


def _config(row: PiracySettings) -> Config:
    return Config(
        low=row.low_threshold,
        medium=row.medium_threshold,
        high=row.high_threshold,
        weights={k: int(v) for k, v in (row.weights or {}).items() if k in RULES},
        sharing_sessions=row.sharing_sessions,
        sharing_ips=row.sharing_ips,
        sharing_countries=row.sharing_countries,
        license_failures=row.license_failures,
        auto_block=row.auto_block,
        auto_block_priority=row.auto_block_priority,
        auto_block_ip=row.auto_block_ip,
        auto_block_hours=row.auto_block_hours,
        concurrent_limit=row.concurrent_limit,
    )


def save_settings(
    org: Organization, data: dict[str, Any], *, user: User | None, request: HttpRequest | None
) -> PiracySettings:
    row = settings_row(org)
    weights = data.pop("weights", None)
    if weights is not None:
        unknown = sorted(set(weights) - set(RULES))
        if unknown:
            raise bad("invalid_weights", f"Unknown rule: {unknown[0]}.")
        row.weights = {k: int(v) for k, v in weights.items()}
    for name, value in data.items():
        setattr(row, name, value)
    if not 0 < row.low_threshold <= row.medium_threshold <= row.high_threshold:
        raise bad(
            "invalid_thresholds",
            "Thresholds must be above zero and in order: low <= medium <= high.",
        )
    row.save()
    cache.delete(_config_key(org.pk))
    audit.record(
        organization=org,
        action="security.piracy_settings_changed",
        actor=user,
        target=row,
        request=request,
        fields=sorted([*data, *(["weights"] if weights is not None else [])]),
    )
    return row


# ============================================================================= findings


def record_finding(
    org_id: Any,
    rule: str,
    *,
    ctx: dict[str, Any],
    dedupe_key: str,
    blocked: bool = False,
    detail: dict[str, Any] | None = None,
    occurred_at: datetime | None = None,
    evaluate: bool = True,
) -> PiracyFinding | None:
    """Store a finding unless the same ``dedupe_key`` was recorded before. Returns the new row
    (and may auto-block the viewer), or None for a duplicate."""
    if not cache.add(f"pf:{org_id}:{dedupe_key}", 1, 3600):
        return None
    config = config_for(org_id)
    user_id = str(ctx.get("userId") or "")
    ip = str(ctx.get("ip") or "")
    finding = PiracyFinding(
        organization_id=org_id,
        rule=rule,
        viewer=viewer_key(user_id, ip),
        user_id=user_id,
        session_id=str(ctx.get("sid") or ""),
        video_id=str(ctx.get("vid") or ""),
        ip=ip,
        country=str(ctx.get("country") or ""),
        device_fingerprint=str(ctx.get("fp") or ""),
        user_agent=str(ctx.get("ua") or "")[:500],
        weight=config.weight(rule),
        blocked=blocked,
        detail=detail or {},
        dedupe_key=dedupe_key[:200],
        occurred_at=occurred_at or timezone.now(),
    )
    try:
        with transaction.atomic():
            PiracyFinding.unscoped.bulk_create([finding])
    except IntegrityError:
        return None
    if evaluate:
        _after_finding(org_id, finding, config)
    return finding


def _hour(moment: datetime | None = None) -> str:
    return (moment or timezone.now()).strftime("%Y%m%d%H")


def record_refusal(org_id: str, code: str, ctx: dict[str, Any]) -> None:
    """A session was refused: store the security event, and a finding when the reason is piracy
    evidence (at most one per viewer, IP, video and reason an hour)."""
    rule = REFUSAL_RULES.get(code)
    config = config_for(org_id)
    ingest.session_refused(org_id, ctx, code, severity=config.weight(rule) if rule else 0)
    if rule is None:
        return
    viewer = viewer_key(str(ctx.get("userId") or ""), ctx.get("ip"))
    finding = record_finding(
        org_id,
        rule,
        ctx=ctx,
        dedupe_key=f"{rule}:{viewer}:{ctx.get('ip', '')}:{ctx.get('vid', '')}:{_hour()}",
        blocked=True,
        detail={"refusal": code},
    )
    if finding is not None:
        _emit_session_blocked(org_id, finding, code)


def _emit_session_blocked(org_id: str, finding: PiracyFinding, code: str) -> None:
    from apps.developers.webhooks import emit

    payload = {
        "kind": "session",
        "reason": code,
        "rule": finding.rule,
        "userId": finding.user_id,
        "ip": finding.ip,
        "country": finding.country,
        "videoId": finding.video_id,
        "entity": None,
    }
    transaction.on_commit(lambda: emit(org_id, "security:blocked", payload))


def client_signals(
    session: dict[str, Any], signals: dict[str, Any], user_agent: str = ""
) -> list[str]:
    """Client-reported signals on a heartbeat. Returns the rules that fired (new or not)."""
    fired = []
    if signals.get("devtools"):
        fired.append("devtools")
    if signals.get("webdriver"):
        fired.append("webdriver")
    if signals.get("headless") or useragent.is_headless(user_agent or session.get("ua", "")):
        fired.append("headless")
    if signals.get("encryptedMedia") is False:
        fired.append("no_eme")
    org_id = session["org"]
    for rule in fired:
        key = f"{rule}:{session.get('sid', '')}"
        if record_finding(org_id, rule, ctx=session, dedupe_key=key) is not None:
            ingest.write(
                security=[
                    ingest.security_row(
                        org_id,
                        session,
                        rule,
                        blocked=False,
                        severity=config_for(org_id).weight(rule),
                    )
                ]
            )
    return fired


def check_sharing(session: dict[str, Any]) -> bool:
    """Credential sharing: more devices live for the userId than ``sharing_sessions``."""
    user_id = session.get("userId", "")
    if not user_id:
        return False
    org_id = session["org"]
    devices = {e.get("dev") for e in liveness.live(org_id, user_id).values()}
    config = config_for(org_id)
    if len(devices) <= config.sharing_sessions:
        return False
    record_finding(
        org_id,
        "concurrent_sessions",
        ctx=session,
        dedupe_key=f"concurrent_sessions:{user_id}:{_hour()}",
        detail={"devices": len(devices), "limit": config.sharing_sessions},
    )
    return True


# ============================================================================= scoring


def score_rules(counts: dict[str, int], config: Config) -> int:
    return sum(config.weight(rule) * min(n, REPEAT_CAP) for rule, n in counts.items())


def viewer_score(org_id: Any, viewer: str, since: datetime | None = None) -> tuple[int, str]:
    since = since or timezone.now() - timedelta(days=SCORE_DAYS)
    counts = Counter(
        PiracyFinding.unscoped.filter(
            organization_id=org_id, viewer=viewer, occurred_at__gte=since
        ).values_list("rule", flat=True)
    )
    config = config_for(org_id)
    score = score_rules(dict(counts), config)
    return score, config.priority(score)


def session_severity(rules: list[str], config: Config) -> int:
    return sum(config.weight(r) for r in set(rules))


def _after_finding(org_id: Any, finding: PiracyFinding, config: Config) -> None:
    if not config.auto_block or finding.rule == "blocked_entity":
        return
    score, priority = viewer_score(org_id, finding.viewer)
    if PRIORITY_RANK[Priority(priority)] < PRIORITY_RANK[Priority(config.auto_block_priority)]:
        return
    from apps.accounts.models import Organization

    org = Organization.objects.get(pk=org_id)
    hours = config.auto_block_hours or None
    reason = f"Auto-block: {priority} priority (score {score}), latest: {RULES[finding.rule].label}"
    if finding.user_id:
        block(org, BlockedEntity.Type.USER_ID, finding.user_id, reason, source="auto", hours=hours)
    if finding.ip and (config.auto_block_ip or not finding.user_id):
        block(org, BlockedEntity.Type.IP, finding.ip, reason, source="auto", hours=hours)


# ============================================================================= blocking


def _blocks_key(org_id: Any) -> str:
    return f"blocks-version:{org_id}"


def active_blocks() -> Q:
    return Q(unblocked_at__isnull=True) & (
        Q(expires_at__isnull=True) | Q(expires_at__gt=timezone.now())
    )


def has_active_blocks(org_id: Any) -> bool:
    """Whether the organization has any block in force. Cached per blocks version (bumped by every
    block and unblock), so most session starts, in organizations that block no one, skip the
    lookup. A block that lapses keeps this true until the cache entry expires, which only costs
    a query."""
    version = cache.get(_blocks_key(org_id)) or 0
    key = f"org-has-blocks:{org_id}:{version}"
    cached = cache.get(key)
    if cached is None:
        cached = (
            BlockedEntity.unscoped.filter(organization_id=org_id).filter(active_blocks()).exists()
        )
        cache.set(key, cached, timeout=BLOCK_CHECK_SECONDS)
    return bool(cached)


def blocked_entity(org_id: Any, user_id: str, ip: str | None) -> BlockedEntity | None:
    """The block that applies to this viewer, if any."""
    if not has_active_blocks(org_id):
        return None
    match = Q(type=BlockedEntity.Type.IP, value=ip or "")
    if user_id:
        match |= Q(type=BlockedEntity.Type.USER_ID, value=user_id)
    return (
        BlockedEntity.unscoped.filter(organization_id=org_id)
        .filter(active_blocks())
        .filter(match)
        .first()
    )


def session_blocked(session: dict[str, Any]) -> BlockedEntity | None:
    """``blocked_entity`` for a running session, cached briefly (asked on every heartbeat)."""
    version = cache.get(_blocks_key(session["org"])) or 0
    key = f"session-block:{session.get('sid', '')}:{version}"
    cached = cache.get(key)
    if cached is not None:
        return None if cached == 0 else BlockedEntity.unscoped.filter(pk=cached).first()
    entity = blocked_entity(session["org"], session.get("userId", ""), session.get("ip"))
    cache.set(key, entity.pk if entity else 0, timeout=BLOCK_CHECK_SECONDS)
    return entity


def _bump(org_id: Any) -> None:
    key = _blocks_key(org_id)
    if not cache.add(key, 1, None):
        try:
            cache.incr(key)
        except ValueError:
            cache.set(key, 1, None)


def _clean_value(kind: str, value: str) -> str:
    text = str(value or "").strip()
    if kind == BlockedEntity.Type.IP:
        try:
            return str(ipaddress.ip_address(text))
        except ValueError as exc:
            raise bad("invalid_ip", f"“{value}” is not an IP address.") from exc
    if not text or len(text) > 128:
        raise bad("invalid_user_id", "Give a userId of 1 to 128 characters.")
    return text


def _viewer_for(kind: str, value: str) -> str:
    return value if kind == BlockedEntity.Type.USER_ID else f"ip:{value}"


def block(
    org: Organization,
    kind: str,
    value: str,
    reason: str = "",
    *,
    source: str = BlockedEntity.Source.MANUAL,
    hours: int | None = None,
    user: User | None = None,
    request: HttpRequest | None = None,
) -> BlockedEntity:
    """Block a userId or IP (idempotent: an active block is returned as it is)."""
    value = _clean_value(kind, value)
    now = timezone.now()
    with transaction.atomic():
        current = (
            BlockedEntity.unscoped.select_for_update()
            .filter(organization=org, type=kind, value=value, unblocked_at__isnull=True)
            .first()
        )
        if current is not None:
            if current.expires_at is None or current.expires_at > now:
                return current
            current.unblocked_at = current.expires_at  # lapsed: close it before a new one
            current.save(update_fields=["unblocked_at", "updated_at"])
        entity = BlockedEntity.unscoped.create(
            organization=org,
            type=kind,
            value=value,
            reason=reason[:300],
            source=source,
            expires_at=now + timedelta(hours=hours) if hours else None,
            created_by=user,
        )
        ViewerAction.unscoped.create(
            organization=org,
            kind=ViewerAction.Kind.BLOCK,
            viewer=_viewer_for(kind, value),
            note=reason[:300],
            automatic=source != BlockedEntity.Source.MANUAL,
            created_by=user,
        )
        audit.record(
            organization=org,
            action="security.blocked",
            actor=user,
            target=entity,
            request=request,
            type=kind,
            value=value,
            source=source,
            reason=reason[:300],
        )
    _bump(org.pk)
    _emit_entity(org.pk, entity, "blocked")
    log.info("piracy.blocked", org=str(org.pk), type=kind, source=source)
    return entity


def _emit_entity(org_id: Any, entity: BlockedEntity, reason: str) -> None:
    from apps.developers.webhooks import emit

    payload = {
        "kind": "entity",
        "reason": reason,
        "rule": None,
        "userId": entity.value if entity.type == BlockedEntity.Type.USER_ID else "",
        "ip": entity.value if entity.type == BlockedEntity.Type.IP else "",
        "country": "",
        "videoId": "",
        "entity": entity_payload(entity),
    }
    transaction.on_commit(lambda: emit(org_id, "security:blocked", payload))


def entity_payload(entity: BlockedEntity) -> dict[str, Any]:
    return {
        "id": entity.pk,
        "type": entity.type,
        "value": entity.value,
        "reason": entity.reason,
        "source": entity.source,
        "expiresAt": entity.expires_at.isoformat() if entity.expires_at else None,
    }


def unblock(entity: BlockedEntity, *, user: User | None, request: HttpRequest | None) -> None:
    if entity.unblocked_at is not None:
        return
    entity.unblocked_at = timezone.now()
    entity.unblocked_by = user
    entity.save(update_fields=["unblocked_at", "unblocked_by", "updated_at"])
    ViewerAction.unscoped.create(
        organization_id=entity.organization_id,
        kind=ViewerAction.Kind.UNBLOCK,
        viewer=_viewer_for(entity.type, entity.value),
        created_by=user,
    )
    audit.record(
        organization=entity.organization,
        action="security.unblocked",
        actor=user,
        target=entity,
        request=request,
        type=entity.type,
        value=entity.value,
    )
    _bump(entity.organization_id)


def warn(
    org: Organization, viewer: str, note: str, *, user: User | None, request: HttpRequest | None
) -> ViewerAction:
    """Record a warning (nothing is enforced)."""
    action = ViewerAction.unscoped.create(
        organization=org,
        kind=ViewerAction.Kind.WARN,
        viewer=viewer[:140],
        note=note[:300],
        created_by=user,
    )
    audit.record(
        organization=org,
        action="security.warned",
        actor=user,
        target=action,
        request=request,
        viewer=viewer[:140],
    )
    return action


# ============================================================================= concurrent limit


def concurrent_refusal(org_id: str, ctx: dict[str, Any]) -> bool:
    """True when the org has a concurrent-session limit and the userId already plays on that
    many other devices."""
    limit = config_for(org_id).concurrent_limit
    user_id = ctx.get("userId", "")
    if not limit or not user_id:
        return False
    return liveness.other_devices(org_id, user_id, ctx.get("dev", "")) >= limit


# ============================================================================= periodic rules


def folder_video_ids(org_id: Any, folder_id: int) -> tuple[str, ...]:
    """Public ids of every video in a folder and its subfolders (trashed ones included: time
    already watched still counts)."""
    from apps.videos.models import Folder, Video

    ids, frontier = {folder_id}, {folder_id}
    for _ in range(Folder.MAX_DEPTH + 1):
        frontier = (
            set(
                Folder.unscoped.filter(organization_id=org_id, parent_id__in=frontier).values_list(
                    "pk", flat=True
                )
            )
            - ids
        )
        if not frontier:
            break
        ids |= frontier
    return tuple(
        Video.unscoped.filter(organization_id=org_id, folder_id__in=ids).values_list(
            "public_id", flat=True
        )
    )


def _ctx(row: dict[str, Any], **extra: Any) -> dict[str, Any]:
    return {
        "userId": row.get("user_id", ""),
        "ip": row.get("ip", ""),
        "country": row.get("country", ""),
        "sid": row.get("session_id", ""),
        "vid": row.get("video_id", ""),
        "fp": row.get("device_fingerprint", ""),
        **extra,
    }


def evaluate_watch_rules(org: Organization, now: datetime | None = None) -> int:
    from . import gating

    if not gating.has(org, gating.WATCH_RULES):
        return 0
    now = now or timezone.now()
    store = get_store()
    found = 0
    for rule in WatchTimeRule.unscoped.filter(organization=org, enabled=True):
        video_ids = folder_video_ids(org.pk, rule.folder_id)
        usage = store.watch_ms_by_user(
            str(org.pk), video_ids, now - timedelta(days=rule.window_days)
        )
        for user_id, watch_ms in sorted(usage.items()):
            if watch_ms <= rule.allowed_seconds * 1000:
                continue
            finding = record_finding(
                org.pk,
                "watch_time",
                ctx={"userId": user_id},
                dedupe_key=f"watch_time:{rule.pk}:{rule.allowed_seconds}:{user_id}",
                detail={
                    "ruleId": rule.pk,
                    "rule": rule.name,
                    "watchedSeconds": watch_ms // 1000,
                    "allowedSeconds": rule.allowed_seconds,
                    "windowDays": rule.window_days,
                },
                occurred_at=now,
            )
            if finding is None:
                continue
            found += 1
            if rule.auto_block:
                block(
                    org,
                    BlockedEntity.Type.USER_ID,
                    user_id,
                    f"Watch-time rule “{rule.name}” exceeded",
                    source=BlockedEntity.Source.WATCH_RULE,
                )
    return found


def run_rules(now: datetime | None = None) -> int:
    """The periodic rules, for every organization with recent events. Returns new findings."""
    from apps.accounts.models import Organization

    now = now or timezone.now()
    store = get_store()
    org_ids = set(store.active_orgs(now - SPREAD_WINDOW))
    org_ids |= {
        str(o)
        for o in WatchTimeRule.unscoped.filter(enabled=True)
        .values_list("organization_id", flat=True)
        .distinct()
    }
    found = 0
    for org in Organization.objects.filter(pk__in=org_ids, is_active=True):
        try:
            found += _run_org(org, now)
        except Exception:  # one organization's failure must not stop the others
            log.exception("piracy.rules_failed", org=str(org.pk))
    return found


def _run_org(org: Organization, now: datetime) -> int:
    store = get_store()
    org_id = str(org.pk)
    config = config_for(org_id)
    found = 0
    for row in store.user_spread(
        org_id, now - SPREAD_WINDOW, config.sharing_ips, config.sharing_countries
    ):
        day = now.date().isoformat()
        ctx = {"userId": row["user_id"], "ip": (row["ip_list"] or [""])[-1]}
        if row["ips"] > config.sharing_ips:
            found += bool(
                record_finding(
                    org_id,
                    "many_ips",
                    ctx=ctx,
                    dedupe_key=f"many_ips:{row['user_id']}:{day}",
                    detail={"ips": row["ip_list"], "count": row["ips"]},
                    occurred_at=now,
                )
            )
        if row["countries"] > config.sharing_countries:
            found += bool(
                record_finding(
                    org_id,
                    "many_countries",
                    ctx=ctx,
                    dedupe_key=f"many_countries:{row['user_id']}:{day}",
                    detail={"countries": row["country_list"], "count": row["countries"]},
                    occurred_at=now,
                )
            )
    for row in store.license_failures(org_id, now - LICENSE_WINDOW, config.license_failures):
        found += bool(
            record_finding(
                org_id,
                "license_failures",
                ctx=_ctx(row),
                dedupe_key=f"license_failures:{row['session_id']}",
                detail={"failures": row["count"]},
                occurred_at=now,
            )
        )
    for row in store.sessions_without_license(org_id, now - ORPHAN_WINDOW, now - ORPHAN_MIN_AGE):
        found += bool(
            record_finding(
                org_id,
                "manifest_without_license",
                ctx=_ctx(row),
                dedupe_key=f"manifest_without_license:{row['session_id']}",
                occurred_at=now,
            )
        )
    found += evaluate_watch_rules(org, now)
    return found


# ============================================================================= tracker views


def _range(start: date, end: date) -> tuple[datetime, datetime]:
    f = Filters(org_id="", start=start, end=end)
    return f.since, f.until


def viewers_table(org: Organization, start: date, end: date) -> list[dict[str, Any]]:
    """One row per viewer with findings in the period, highest score first."""
    since, until = _range(start, end)
    config = config_for(org.pk)
    findings = PiracyFinding.unscoped.filter(
        organization=org, occurred_at__gte=since, occurred_at__lt=until
    ).values_list("viewer", "rule", "user_id", "ip", "country", "occurred_at", "blocked")
    rows: dict[str, dict[str, Any]] = {}
    per_rule: dict[str, Counter[str]] = defaultdict(Counter)
    for viewer, rule, user_id, ip, country, occurred_at, blocked in findings:
        row = rows.setdefault(
            viewer,
            {
                "viewer": viewer,
                "user_id": user_id,
                "ip": ip,
                "findings": 0,
                "blocked_findings": 0,
                "countries": set(),
                "ips": set(),
                "last_seen": occurred_at,
            },
        )
        row["findings"] += 1
        row["blocked_findings"] += int(blocked)
        if country:
            row["countries"].add(country)
        if ip:
            row["ips"].add(ip)
        if occurred_at >= row["last_seen"]:
            row["last_seen"], row["ip"] = occurred_at, ip or row["ip"]
        per_rule[viewer][rule] += 1
    blocked_counts = blocked_sessions_by_viewer(org, start, end)
    users = {r["user_id"] for r in rows.values() if r["user_id"]}
    ips = {r["ip"] for r in rows.values() if r["ip"]}
    active = BlockedEntity.unscoped.filter(organization=org).filter(active_blocks())
    blocked_users = set(
        active.filter(type=BlockedEntity.Type.USER_ID, value__in=users).values_list(
            "value", flat=True
        )
    )
    blocked_ips = set(
        active.filter(type=BlockedEntity.Type.IP, value__in=ips).values_list("value", flat=True)
    )
    warned = set(
        ViewerAction.unscoped.filter(
            organization=org, kind=ViewerAction.Kind.WARN, viewer__in=list(rows)
        ).values_list("viewer", flat=True)
    )
    out = []
    for viewer, row in rows.items():
        counts = per_rule[viewer]
        score = score_rules(dict(counts), config)
        top = max(
            counts, key=lambda r: (config.weight(r) * min(counts[r], REPEAT_CAP), counts[r], r)
        )
        out.append(
            {
                "viewer": viewer,
                "user_id": row["user_id"],
                "ip": row["ip"],
                "blocked_sessions": max(blocked_counts.get(viewer, 0), row["blocked_findings"]),
                "findings": row["findings"],
                "top_reason": top,
                "top_reason_label": RULES[top].label if top in RULES else top,
                "reasons": dict(sorted(counts.items())),
                "score": score,
                "priority": config.priority(score),
                "countries": sorted(row["countries"]),
                "ip_count": len(row["ips"]),
                "last_seen": row["last_seen"],
                "blocked": row["user_id"] in blocked_users or row["ip"] in blocked_ips,
                "warned": viewer in warned,
            }
        )
    out.sort(key=lambda r: (-r["score"], -r["findings"], r["viewer"]))
    return out


def blocked_sessions_by_viewer(org: Organization, start: date, end: date) -> dict[str, int]:
    return get_store().blocked_by_viewer(Filters(org_id=str(org.pk), start=start, end=end))


def summary(org: Organization, start: date, end: date) -> dict[str, Any]:
    table = viewers_table(org, start, end)
    f = Filters(org_id=str(org.pk), start=start, end=end)
    blocked = sum(r["count"] for r in get_store().security_reasons(f))
    by_priority = Counter(r["priority"] for r in table)
    return {
        "total_attempts": sum(r["findings"] for r in table),
        "blocked_sessions": blocked,
        "confirmed_piracy": sum(1 for r in table if r["priority"] == Priority.HIGH or r["blocked"]),
        "flagged_viewers": len(table),
        "active_blocks": BlockedEntity.unscoped.filter(organization=org)
        .filter(active_blocks())
        .count(),
        "by_priority": {p.value: by_priority.get(p.value, 0) for p in Priority},
        "by_rule": dict(
            Counter(
                PiracyFinding.unscoped.filter(
                    organization=org, occurred_at__gte=f.since, occurred_at__lt=f.until
                ).values_list("rule", flat=True)
            )
        ),
    }


def timeline(
    org: Organization, viewer: str, start: date, end: date, limit: int = 300
) -> dict[str, Any]:
    """Everything known about one viewer, newest first: findings, sessions, team actions."""
    from apps.videos.models import Video

    since, until = _range(start, end)
    config = config_for(org.pk)
    findings = list(
        PiracyFinding.unscoped.filter(
            organization=org, viewer=viewer, occurred_at__gte=since, occurred_at__lt=until
        )[:limit]
    )
    sessions = [
        s for s in get_store().viewer_sessions(str(org.pk), viewer, since, limit) if s["ts"] < until
    ]
    actions = ViewerAction.unscoped.filter(
        organization=org, viewer=viewer, created_at__gte=since, created_at__lt=until
    ).select_related("created_by")[:limit]
    video_ids = {f.video_id for f in findings} | {s["video_id"] for s in sessions}
    titles = dict(
        Video.unscoped.filter(organization=org, public_id__in=video_ids).values_list(
            "public_id", "title"
        )
    )
    rules_by_session: dict[str, list[str]] = defaultdict(list)
    for f in findings:
        if f.session_id:
            rules_by_session[f.session_id].append(f.rule)
    items: list[dict[str, Any]] = []
    for f in findings:
        items.append(
            {
                "at": f.occurred_at,
                "kind": "finding",
                "code": f.rule,
                "label": RULES[f.rule].label if f.rule in RULES else f.rule,
                "session_id": f.session_id,
                "video_id": f.video_id,
                "video_title": titles.get(f.video_id, ""),
                "ip": f.ip,
                "country": f.country,
                "device_fingerprint": f.device_fingerprint,
                "user_agent": f.user_agent,
                "device": "",
                "weight": f.weight,
                "blocked": f.blocked,
                "detail": f.detail,
                "actor": "",
            }
        )
    for s in sessions:
        items.append(
            {
                "at": s["ts"],
                "kind": "session",
                "code": "session_started",
                "label": "Session started",
                "session_id": s["session_id"],
                "video_id": s["video_id"],
                "video_title": titles.get(s["video_id"], ""),
                "ip": s["ip"],
                "country": s["country"],
                "device_fingerprint": s["device_fingerprint"],
                "user_agent": "",
                "device": " · ".join(x for x in (s["device"], s["browser"], s["os"]) if x),
                "weight": session_severity(rules_by_session.get(s["session_id"], []), config),
                "blocked": False,
                "detail": {},
                "actor": "",
            }
        )
    for a in actions:
        items.append(
            {
                "at": a.created_at,
                "kind": "action",
                "code": a.kind,
                "label": a.get_kind_display(),
                "session_id": "",
                "video_id": "",
                "video_title": "",
                "ip": "",
                "country": "",
                "device_fingerprint": "",
                "user_agent": "",
                "device": "",
                "weight": 0,
                "blocked": a.kind == ViewerAction.Kind.BLOCK,
                "detail": {"note": a.note, "automatic": a.automatic},
                "actor": a.created_by.display_name if a.created_by else "Automatic",
            }
        )
    items.sort(key=lambda i: i["at"], reverse=True)
    counts = Counter(f.rule for f in findings)
    score = score_rules(dict(counts), config)
    user_id = "" if viewer.startswith("ip:") else viewer
    ip = viewer[3:] if viewer.startswith("ip:") else ""
    blocks = BlockedEntity.unscoped.filter(organization=org).filter(active_blocks())
    match = Q(type=BlockedEntity.Type.USER_ID, value=user_id) if user_id else Q(pk__in=[])
    ips = {f.ip for f in findings if f.ip} | {s["ip"] for s in sessions if s["ip"]} | {ip}
    match |= Q(type=BlockedEntity.Type.IP, value__in=[i for i in ips if i])
    return {
        "viewer": viewer,
        "user_id": user_id,
        "score": score,
        "priority": config.priority(score),
        "reasons": dict(sorted(counts.items())),
        "blocks": list(blocks.filter(match)),
        "items": items[:limit],
    }
