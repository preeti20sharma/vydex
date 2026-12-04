"""Demo analytics for ``seed_demo``: 30 days of playback for Demo Academy's videos, security
refusals, piracy findings at every priority, a few blocks and a watch-time rule.

Idempotent: events are written only when the organization has none yet; findings, blocks and the
rule are keyed so a second run adds nothing. Fast: every table is filled with bulk inserts.
"""

from __future__ import annotations

import random
from datetime import UTC, datetime, timedelta
from typing import TYPE_CHECKING, Any

from django.utils import timezone

from . import ingest, piracy
from .models import BlockedEntity, PiracyFinding, ViewerAction, WatchTimeRule
from .store import PlaybackRow, SecurityRow, get_store
from .store.base import viewer_key

if TYPE_CHECKING:
    from apps.accounts.models import Organization, User

DAYS = 30
LEARNERS = [f"learner-{n:04d}" for n in (101, 117, 123, 138, 142, 156, 161, 175, 189, 194,
                                          203, 211, 226, 238, 245, 257, 263, 272, 288, 299,
                                          304, 318, 325, 331, 346, 352, 367, 379, 384, 398)]  # fmt: skip
CLIENTS = [
    # (weight, user agent)
    (34, "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) "
         "Chrome/131.0.0.0 Safari/537.36"),
    (16, "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like "
         "Gecko) Version/18.1 Safari/605.1.15"),
    (18, "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) "
         "Chrome/131.0.0.0 Mobile Safari/537.36"),
    (14, "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, "
         "like Gecko) Version/18.1 Mobile/15E148 Safari/604.1"),
    (8, "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0"),
    (6, "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0"),
    (4, "Mozilla/5.0 (iPad; CPU OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) "
        "Version/18.1 Mobile/15E148 Safari/604.1"),
]  # fmt: skip
COUNTRIES = [(40, "IN"), (22, "US"), (12, "GB"), (8, "DE"), (6, "CA"), (5, "AU"), (4, "SG"),
             (3, "AE")]  # fmt: skip
RENDITIONS = [(720, 2_800_000), (1080, 5_000_000), (480, 1_400_000), (360, 800_000)]


def _pick(rng: random.Random, weighted: list[tuple[int, Any]]) -> Any:
    return rng.choices([v for _, v in weighted], weights=[w for w, _ in weighted])[0]


def _ip(rng: random.Random) -> str:
    # Documentation ranges (RFC 5737): never someone's real address.
    block = rng.choice(["192.0.2", "198.51.100", "203.0.113"])
    return f"{block}.{rng.randint(2, 254)}"


def _sessions(org: Organization, videos: list[Any], now: datetime) -> list[PlaybackRow]:
    from .ingest import fingerprint
    from .useragent import parse

    rng = random.Random(20261204)  # noqa: S311 - repeatable demo data, not secrets
    rows: list[PlaybackRow] = []
    homes = {u: (_ip(rng), _pick(rng, COUNTRIES), _pick(rng, CLIENTS)) for u in LEARNERS}
    weights = {v.public_id: w for v, w in zip(videos, [5, 9, 7, 3, 2, 2], strict=False)}
    for day_offset in range(DAYS - 1, -1, -1):
        day = (now - timedelta(days=day_offset)).date()
        weekday = day.weekday() < 5
        count = rng.randint(9, 16) if weekday else rng.randint(4, 8)
        count += (DAYS - day_offset) // 6  # a growing course
        for n in range(count):
            video = rng.choices(videos, weights=[weights.get(v.public_id, 1) for v in videos])[0]
            anonymous = rng.random() < 0.12
            user_id = "" if anonymous else rng.choice(LEARNERS)
            ip, country, ua = homes.get(user_id) or (
                _ip(rng),
                _pick(rng, COUNTRIES),
                _pick(rng, CLIENTS),
            )
            if user_id and rng.random() < 0.1:  # travelling, or on mobile data
                ip = _ip(rng)
            hour = rng.choice([7, 9, 11, 13, 15, 17, 19, 20, 21, 22])
            started = datetime(day.year, day.month, day.day, hour, rng.randint(0, 59), n % 60,
                               tzinfo=UTC)  # fmt: skip
            if started > now:
                started = now - timedelta(minutes=5 + n)
            client = parse(ua)
            height, bitrate = _pick(rng, [(45, RENDITIONS[0]), (30, RENDITIONS[1]),
                                          (15, RENDITIONS[2]), (10, RENDITIONS[3])])  # fmt: skip
            sid = f"demo{day:%m%d}{n:03d}{rng.randint(0, 9999):04d}"
            base = {
                "org_id": str(org.pk),
                "video_id": video.public_id,
                "session_id": sid,
                "user_id": user_id,
                "ip": ip,
                "country": country,
                "device": client.device,
                "browser": client.browser,
                "os": client.os,
                "device_fingerprint": fingerprint(ua, "en-US,en;q=0.9"),
                "referrer_domain": "academy.example.com",
            }
            rows.append(PlaybackRow(event="session", ts=started, **base))
            rows.append(PlaybackRow(event="manifest", ts=started + timedelta(seconds=1), **base))
            rows.append(PlaybackRow(event="license", ts=started + timedelta(seconds=2), **base))
            if rng.random() < 0.08:  # opened the page, never pressed play
                continue
            duration = float(video.duration or 60)
            share = rng.choice([1.0, 1.0, 0.9, 0.75, 0.5, 0.3, 0.15])
            watched = max(10.0, duration * share)
            t = started + timedelta(seconds=3)
            rows.append(PlaybackRow(event="start", ts=t, position=0, **base))
            position = 0.0
            while position + 10 <= watched:
                position += 10
                t += timedelta(seconds=10)
                rows.append(
                    PlaybackRow(
                        event="heartbeat",
                        ts=t,
                        position=position,
                        watched_ms=10_000,
                        rendition_height=height,
                        bitrate=bitrate,
                        buffer_ms=rng.randint(4000, 30000),
                        bytes_estimate=bitrate * 10 // 8,
                        **base,
                    )
                )
            ended = share == 1.0
            rows.append(
                PlaybackRow(
                    event="ended" if ended else "pause",
                    ts=t + timedelta(seconds=3),
                    position=duration if ended else position,
                    **base,
                )
            )
    return rows


REFUSALS = [
    # (reason, count, viewer, ip, country)
    ("domain_not_allowed", 14, "", "198.51.100.200", "US"),
    ("domain_not_allowed", 6, "learner-0226", "203.0.113.90", "IN"),
    ("otp_reused", 9, "learner-0142", "192.0.2.61", "RO"),
    ("country_not_allowed", 7, "", "203.0.113.150", "BR"),
    ("blocked", 5, "learner-0142", "192.0.2.61", "RO"),
    ("concurrent_limit", 3, "learner-0175", "198.51.100.12", "IN"),
    ("ip_not_allowed", 2, "", "192.0.2.230", "NL"),
]


def _refusals(org: Organization, now: datetime) -> list[SecurityRow]:
    rng = random.Random(42)  # noqa: S311 - repeatable demo data, not secrets
    rows = []
    ua = CLIENTS[0][1]
    for reason, count, user_id, ip, country in REFUSALS:
        for i in range(count):
            rows.append(
                SecurityRow(
                    org_id=str(org.pk),
                    reason=reason,
                    ts=now - timedelta(days=rng.randint(0, DAYS - 2), hours=i % 12, minutes=i),
                    user_id=user_id,
                    ip=ip,
                    country=country,
                    user_agent=ua,
                    blocked=True,
                )
            )
    # Mobile SDK integrity verdicts, recorded unverified in stub mode (apps.analytics.integrity).
    for i, (user_id, platform, app) in enumerate(INTEGRITY):
        rows.append(
            SecurityRow(
                org_id=str(org.pk),
                reason="app_integrity",
                ts=now - timedelta(days=i + 1, hours=3),
                user_id=user_id,
                ip="198.51.100.44",
                country="IN",
                user_agent="okhttp/4.12.0" if platform == "play_integrity" else "CFNetwork/1490",
                detail=f"unverified {platform} app={app} token=demo{i:012d}",
                blocked=False,
            )
        )
    return rows


INTEGRITY = [
    ("learner-0118", "play_integrity", "com.example.academy"),
    ("learner-0204", "app_attest", "com.example.academy"),
]


# (viewer, rule, days ago, ip, country, user agent or "", blocked, detail)
FINDINGS: list[tuple[str, str, int, str, str, str, bool, dict[str, Any]]] = [
    # High: learner-0142 shares one account across countries and tools.
    ("learner-0142", "many_countries", 6, "192.0.2.61", "RO", "", False,
     {"countries": ["IN", "RO", "VN"], "count": 3}),
    ("learner-0142", "many_ips", 6, "192.0.2.61", "RO", "", False, {"count": 9}),
    ("learner-0142", "otp_reuse", 5, "192.0.2.61", "RO", "", True, {"refusal": "otp_reused"}),
    ("learner-0142", "otp_reuse", 4, "192.0.2.61", "RO", "", True, {"refusal": "otp_reused"}),
    ("learner-0142", "headless", 4, "192.0.2.61", "RO",
     "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) "
     "HeadlessChrome/131.0.0.0 Safari/537.36", False, {}),
    ("learner-0142", "blocked_entity", 2, "192.0.2.61", "RO", "", True, {"refusal": "blocked"}),
    # High: learner-0331 runs a stream ripper.
    ("learner-0331", "manifest_without_license", 9, "203.0.113.77", "IN", "", False, {}),
    ("learner-0331", "manifest_without_license", 8, "203.0.113.77", "IN", "", False, {}),
    ("learner-0331", "webdriver", 8, "203.0.113.77", "IN", "", False, {}),
    ("learner-0331", "license_failures", 7, "203.0.113.77", "IN", "", False, {"failures": 12}),
    # Medium: learner-0175 shares a login with a friend.
    ("learner-0175", "concurrent_sessions", 11, "198.51.100.12", "IN", "", False,
     {"devices": 4, "limit": 3}),
    ("learner-0175", "concurrent_limit", 3, "198.51.100.12", "IN", "", True,
     {"refusal": "concurrent_limit"}),
    # Medium: learner-0226 embeds lessons on a site of their own.
    ("learner-0226", "bad_origin", 12, "203.0.113.90", "IN", "", True,
     {"refusal": "domain_not_allowed"}),
    ("learner-0226", "bad_origin", 10, "203.0.113.90", "IN", "", True,
     {"refusal": "domain_not_allowed"}),
    # Low: curious learners.
    ("learner-0263", "devtools", 3, "198.51.100.33", "GB", "", False, {}),
    ("learner-0304", "no_eme", 14, "192.0.2.18", "US", "", False, {}),
    ("ip:198.51.100.200", "bad_origin", 1, "198.51.100.200", "US", "", True,
     {"refusal": "domain_not_allowed"}),
]  # fmt: skip


def _findings(org: Organization, now: datetime) -> None:
    config = piracy.config_for(org.pk)
    rows = []
    for i, (viewer, rule, days_ago, ip, country, ua, blocked, detail) in enumerate(FINDINGS):
        user_id = "" if viewer.startswith("ip:") else viewer
        rows.append(
            PiracyFinding(
                organization=org,
                rule=rule,
                viewer=viewer_key(user_id, ip),
                user_id=user_id,
                session_id=f"demo-finding-{i:03d}",
                ip=ip,
                country=country,
                device_fingerprint=ingest.fingerprint(ua or CLIENTS[0][1]),
                user_agent=ua or CLIENTS[0][1],
                weight=config.weight(rule),
                blocked=blocked,
                detail=detail,
                dedupe_key=f"demo:{i:03d}:{rule}:{viewer}",
                occurred_at=now - timedelta(days=days_ago, hours=i % 9),
            )
        )
    PiracyFinding.unscoped.bulk_create(rows, ignore_conflicts=True)


def _blocks(org: Organization, owner: User, now: datetime) -> None:
    blocks = [
        (BlockedEntity.Type.USER_ID, "learner-0142", "Account shared across three countries",
         BlockedEntity.Source.MANUAL, None, owner),
        (BlockedEntity.Type.IP, "203.0.113.77", "Auto-block: high priority (score 145)",
         BlockedEntity.Source.AUTO, now + timedelta(hours=20), None),
        (BlockedEntity.Type.IP, "198.51.100.200", "Embedding lessons on a copy site",
         BlockedEntity.Source.MANUAL, now + timedelta(days=6), owner),
    ]  # fmt: skip
    for kind, value, reason, source, expires, user in blocks:
        if BlockedEntity.unscoped.filter(organization=org, type=kind, value=value).exists():
            continue  # seeded before (and maybe unblocked since: leave it so)
        BlockedEntity.unscoped.create(
            organization=org,
            type=kind,
            value=value,
            reason=reason,
            source=source,
            expires_at=expires,
            created_by=user,
        )
        ViewerAction.unscoped.create(
            organization=org,
            kind=ViewerAction.Kind.BLOCK,
            viewer=value if kind == BlockedEntity.Type.USER_ID else f"ip:{value}",
            note=reason,
            automatic=source != BlockedEntity.Source.MANUAL,
            created_by=user,
        )
    from .piracy import _bump

    _bump(org.pk)  # session starts cache "no blocks" per blocks version
    if not ViewerAction.unscoped.filter(organization=org, kind=ViewerAction.Kind.WARN).exists():
        ViewerAction.unscoped.create(
            organization=org,
            kind=ViewerAction.Kind.WARN,
            viewer="learner-0226",
            note="Emailed about embedding lessons on a personal site",
            created_by=owner,
        )


def seed(org: Organization, owner: User) -> str:
    """Returns a one-line summary for the command's output."""
    from apps.videos.models import Folder, Video, VideoStatus

    now = timezone.now()
    course = Folder.unscoped.filter(organization=org, name="Video security basics").first()
    if course is not None:
        WatchTimeRule.unscoped.get_or_create(
            organization=org,
            name="Video security basics: 4 hours",
            defaults={
                "folder": course,
                "allowed_seconds": 4 * 3600,
                "window_days": 180,
                "auto_block": False,
                "created_by": owner,
            },
        )
    _findings(org, now)
    _blocks(org, owner, now)
    store = get_store()
    if store.has_events(str(org.pk)):
        return "analytics already seeded"
    videos = list(
        Video.unscoped.filter(organization=org, status=VideoStatus.READY, deleted_at=None)
        .exclude(duration=None)
        .order_by("created_at")
    )
    if not videos:
        return "no ready videos to seed analytics for"
    playback = _sessions(org, videos, now)
    security = _refusals(org, now)
    ingest.persist(playback, security)
    return f"{len(playback)} playback and {len(security)} security events in the {store.name} store"
