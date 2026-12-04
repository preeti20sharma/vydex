"""Usage metering: monthly bandwidth, storage, live hours, allowances, overage estimates, warnings.

**Periods.** Plans in ``plans.json`` give bandwidth *per month*. A subscription's months run from
the day it started: a plan that started on 15 March meters 15 March to 14 April, then 15 April to
14 May, and so on (``month_bounds``). The trial is one 30-day "month". Renewals extend the end
date but keep the same monthly rhythm.

**Allowance.** Bandwidth for a month = the plan's monthly bandwidth + bandwidth top-ups bought for
that month. Storage = the plan's storage + storage top-ups that run until the plan's end date.

**Usage.** ``UsageDaily`` holds one row per organization and UTC day, written by the hourly
rollup (``rollup``) from Phase 7's ``apps.analytics.ingest.bandwidth_bytes`` and the library's
storage total. Today is always read live, so meters never lag behind by an hour.

**Warnings.** At each ``usagePolicy.warnAt`` threshold (80 % and 100 %) of a month's bandwidth or
of storage, the owners and billing members get one email per threshold per month, and a
``UsageNotice`` row shows a banner in the dashboard.

**Grace.** Playback keeps working up to ``usagePolicy.bandwidthGracePercent`` past the month's
bandwidth (20 %). Beyond that, *new* playback sessions are refused with ``bandwidth_exhausted``
until a top-up or the next month; sessions already playing are never cut. Overage is never charged
automatically: ``overage_estimate`` only shows what top-ups would cost at the plan's rates.
"""

from __future__ import annotations

import calendar
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal
from typing import TYPE_CHECKING, Any

import structlog
from django.conf import settings
from django.core.cache import cache
from django.db.models import Sum
from django.utils import timezone

from apps.core.roles import Role
from apps.core.tenancy import tenant_context

from . import plans
from .models import Subscription, TopUp, UsageDaily, UsageNotice

if TYPE_CHECKING:
    from apps.accounts.models import Organization

log = structlog.get_logger(__name__)

GB = 10**9  # decimal, like CDN and cloud bandwidth billing: 1 GB = 1000 MB
HOUR = 3600
CACHE_SECONDS = 60
CENT = Decimal("0.01")
_CURRENT = [Subscription.Status.TRIALING, Subscription.Status.ACTIVE]


def utc_today(now: datetime | None = None) -> date:
    return (now or timezone.now()).astimezone(UTC).date()


def add_months(day: date, months: int) -> date:
    """``day`` moved by whole months, clipped to the end of shorter months (31 Jan + 1 = 28 Feb)."""
    index = day.month - 1 + months
    year, month = day.year + index // 12, index % 12 + 1
    return date(year, month, min(day.day, calendar.monthrange(year, month)[1]))


def add_months_dt(moment: datetime, months: int) -> datetime:
    moved = add_months(moment.date(), months)
    return moment.replace(year=moved.year, month=moved.month, day=moved.day)


def month_bounds(sub: Subscription, today: date | None = None) -> tuple[date, date]:
    """The subscription month containing ``today``: [start, end), as UTC dates."""
    today = today or utc_today()
    anchor = sub.starts_at.astimezone(UTC).date()
    if sub.is_trial:
        # The trial is a single period from start to end.
        return anchor, max(anchor + timedelta(days=1), sub.expires_at.astimezone(UTC).date())
    if today < anchor:
        return anchor, add_months(anchor, 1)
    months = (today.year - anchor.year) * 12 + (today.month - anchor.month)
    while months > 0 and add_months(anchor, months) > today:
        months -= 1
    while add_months(anchor, months + 1) <= today:
        months += 1
    return add_months(anchor, months), add_months(anchor, months + 1)


# ----------------------------------------------------------------------------- usage


def storage_bytes(org: Organization) -> int:
    from apps.videos.services import usage

    return usage(org).storage_bytes


def bandwidth_between(org: Organization, start: date, end: date, today: date | None = None) -> int:
    """Bytes delivered on UTC days [start, end). Past days come from the rollup, today is live."""
    from apps.analytics.ingest import bandwidth_bytes

    today = today or utc_today()
    past = UsageDaily.unscoped.filter(
        organization=org, date__gte=start, date__lt=min(end, today)
    ).aggregate(total=Sum("bandwidth_bytes"))["total"]
    live = bandwidth_bytes(org, today) if start <= today < end else 0
    return int(past or 0) + int(live)


def live_seconds_between(org: Organization, start: date, end: date) -> int:
    """Seconds encoders were publishing (live sessions) between two UTC dates."""
    from apps.live.models import LiveSession

    begin = datetime.combine(start, datetime.min.time(), tzinfo=UTC)
    finish = datetime.combine(end, datetime.min.time(), tzinfo=UTC)
    now = timezone.now()
    total = 0
    sessions = LiveSession.unscoped.filter(organization=org, started_at__lt=finish).exclude(
        ended_at__lt=begin
    )
    for session in sessions.only("started_at", "ended_at"):
        stop = min(session.ended_at or now, finish)
        total += max(0, int((stop - max(session.started_at, begin)).total_seconds()))
    return total


def topup_gb(sub: Subscription, kind: str, today: date | None = None) -> int:
    today = today or utc_today()
    total = TopUp.unscoped.filter(
        subscription=sub, kind=kind, valid_from__lte=today, valid_until__gt=today
    ).aggregate(total=Sum("gb"))["total"]
    return int(total or 0)


def storage_limit_gb(sub: Subscription, today: date | None = None) -> int:
    """The plan's storage plus storage top-ups in force. Uploads stop at this size."""
    return sub.storage_gb + topup_gb(sub, TopUp.Kind.STORAGE, today)


def bandwidth_limit_gb(sub: Subscription, today: date | None = None) -> int:
    return sub.bandwidth_gb + topup_gb(sub, TopUp.Kind.BANDWIDTH, today)


# ----------------------------------------------------------------------------- meters


@dataclass
class Meter:
    key: str  # bandwidth, storage, live_hours
    label: str
    unit: str  # bytes or seconds
    used: int
    limit: int | None  # None: no limit
    included: int | None
    topup: int
    period_start: date | None
    period_end: date | None
    projected: int | None = None
    percent: float | None = None
    level: str = "ok"  # ok, warning (>= first threshold), exceeded (>= 100 %)

    def __post_init__(self) -> None:
        if self.limit:
            self.percent = round(self.used * 100 / self.limit, 1)
            warn = plans.usage_policy().warn_at[0] if plans.usage_policy().warn_at else 80
            if self.percent >= 100:
                self.level = "exceeded"
            elif self.percent >= warn:
                self.level = "warning"


def _project(used: int, start: date, end: date, today: date) -> int:
    """Linear projection of a month's usage from the days so far (today counts as half)."""
    elapsed = (today - start).days + 0.5
    length = max(1, (end - start).days)
    if elapsed <= 0:
        return used
    return int(used * length / min(elapsed, length))


def meters(sub: Subscription, today: date | None = None) -> list[Meter]:
    today = today or utc_today()
    org = sub.organization
    start, end = month_bounds(sub, today)
    if sub.kind == Subscription.Kind.LIVE:
        hours = plans.plan_limits("live", sub.plan_id).get("liveHours")
        used = live_seconds_between(org, start, end)
        return [
            Meter(
                key="live_hours",
                label="Streaming hours",
                unit="seconds",
                used=used,
                limit=None if hours is None else hours * HOUR,
                included=None if hours is None else hours * HOUR,
                topup=0,
                period_start=start,
                period_end=end,
                projected=_project(used, start, end, today),
            )
        ]
    bw_topup = topup_gb(sub, TopUp.Kind.BANDWIDTH, today)
    st_topup = topup_gb(sub, TopUp.Kind.STORAGE, today)
    bandwidth = bandwidth_between(org, start, end, today)
    return [
        Meter(
            key="bandwidth",
            label="Bandwidth this month",
            unit="bytes",
            used=bandwidth,
            limit=(sub.bandwidth_gb + bw_topup) * GB,
            included=sub.bandwidth_gb * GB,
            topup=bw_topup * GB,
            period_start=start,
            period_end=end,
            projected=_project(bandwidth, start, end, today),
        ),
        Meter(
            key="storage",
            label="Storage",
            unit="bytes",
            used=storage_bytes(org),
            limit=(sub.storage_gb + st_topup) * GB,
            included=sub.storage_gb * GB,
            topup=st_topup * GB,
            period_start=None,
            period_end=None,
        ),
    ]


@dataclass
class OverageLine:
    key: str
    label: str
    over: Decimal  # GB or hours over the allowance
    projected_over: Decimal
    rate: Decimal | None
    amount: Decimal | None
    projected_amount: Decimal | None


@dataclass
class OverageEstimate:
    currency: str
    lines: list[OverageLine] = field(default_factory=list)
    amount: Decimal = Decimal("0.00")
    projected_amount: Decimal = Decimal("0.00")
    note: str = ""


_RATE_KEYS = {"bandwidth": "bandwidthGB", "storage": "storageGB", "live_hours": "liveHours"}


def overage_estimate(sub: Subscription, readings: list[Meter]) -> OverageEstimate:
    """What the usage above the allowance would cost at the plan's overage rates. Never charged."""
    catalog = "live" if sub.kind == Subscription.Kind.LIVE else "vod"
    rates = plans.overage_rates(catalog, sub.plan_id)
    estimate = OverageEstimate(
        currency=str(plans.load_plans()["currency"]),
        note=(
            "An estimate at your plan's overage rates. Nothing is charged automatically: add a "
            "top-up pack if you need more."
        ),
    )
    for meter in readings:
        if meter.limit is None:
            continue
        per = Decimal(HOUR) if meter.unit == "seconds" else Decimal(GB)
        over = max(Decimal(0), Decimal(meter.used - meter.limit) / per)
        projected = max(Decimal(0), Decimal((meter.projected or meter.used) - meter.limit) / per)
        rate = rates.get(_RATE_KEYS[meter.key])
        amount = (over * rate).quantize(CENT, ROUND_HALF_UP) if rate is not None else None
        projected_amount = (
            (projected * rate).quantize(CENT, ROUND_HALF_UP) if rate is not None else None
        )
        estimate.lines.append(
            OverageLine(
                key=meter.key,
                label=meter.label,
                over=over.quantize(CENT, ROUND_HALF_UP),
                projected_over=projected.quantize(CENT, ROUND_HALF_UP),
                rate=rate,
                amount=amount,
                projected_amount=projected_amount,
            )
        )
        estimate.amount += amount or Decimal(0)
        estimate.projected_amount += projected_amount or Decimal(0)
    return estimate


# ----------------------------------------------------------------------------- grace rule


def _current_vod(org: Organization) -> Subscription | None:
    from .services import current_subscription

    sub = current_subscription(org)
    return sub if sub is not None and sub.is_current else None


def over_grace(sub: Subscription, today: date | None = None) -> bool:
    """Whether this month's bandwidth is past the allowance plus the grace in plans.json."""
    grace = plans.usage_policy().bandwidth_grace_percent
    if grace is None:
        return False
    today = today or utc_today()
    start, end = month_bounds(sub, today)
    limit = bandwidth_limit_gb(sub, today) * GB
    used = bandwidth_between(sub.organization, start, end, today)
    return used > limit * (100 + grace) / 100


def bandwidth_allowed(org_id: Any) -> bool:
    """Cached for a minute: playback asks on every new session."""
    from apps.accounts.models import Organization

    key = f"bw-ok:{org_id}"
    cached = cache.get(key)
    if cached is not None:
        return bool(cached)
    org = Organization.objects.filter(pk=org_id).first()
    sub = _current_vod(org) if org else None
    ok = not (sub is not None and over_grace(sub))
    cache.set(key, ok, timeout=CACHE_SECONDS)
    return ok


# ----------------------------------------------------------------------------- rollup


def rollup_day(org: Organization, day: date, today: date | None = None) -> UsageDaily:
    """Write one day's metered usage. Storage is a snapshot: taken for today, kept for past days."""
    from apps.analytics.ingest import bandwidth_bytes

    today = today or utc_today()
    with tenant_context(org):
        row = UsageDaily.objects.filter(date=day).first()
        bandwidth = int(bandwidth_bytes(org, day))
        if row is None:
            row = UsageDaily(organization=org, date=day, storage_bytes=storage_bytes(org))
        elif day >= today:
            row.storage_bytes = storage_bytes(org)
        row.bandwidth_bytes = bandwidth
        row.save()
    return row


def billable_orgs() -> list[Organization]:
    """Organizations with a trial or plan in force."""
    from apps.accounts.models import Organization

    ids = (
        Subscription.unscoped.filter(status__in=_CURRENT)
        .values_list("organization_id", flat=True)
        .distinct()
    )
    return list(Organization.objects.filter(pk__in=list(ids), is_active=True))


def rollup(now: datetime | None = None) -> int:
    """Hourly (Beat ``rollup-usage``): yesterday's final numbers and today's so far, then the
    80 %/100 % checks. Returns how many organizations were metered."""
    today = utc_today(now)
    count = 0
    for org in billable_orgs():
        try:
            rollup_day(org, today - timedelta(days=1), today)
            rollup_day(org, today, today)
            check_thresholds(org, today)
            count += 1
        except Exception:  # one organization's failure must not stop the others
            log.exception("billing.rollup_failed", org=str(org.pk))
    return count


# ----------------------------------------------------------------------------- notices


def billing_recipients(org: Organization) -> list[str]:
    """Owners and billing members: the people who get usage warnings and expiry reminders."""
    from apps.accounts.models import Membership

    return sorted(
        Membership.objects.filter(organization=org, role__in=[Role.OWNER, Role.BILLING])
        .select_related("user")
        .values_list("user__email", flat=True)
    )


_LABELS = {"bandwidth": "bandwidth this month", "storage": "storage"}


def _send(org: Organization, template: str, recipients: list[str], ctx: dict[str, Any]) -> None:
    from workers.emails import send_templated_email

    if recipients:
        send_templated_email.delay(
            template,
            recipients,
            {"org_name": org.name, "billing_url": f"{settings.DASHBOARD_URL}/billing", **ctx},
        )


def check_thresholds(
    org: Organization, today: date | None = None, notify: bool = True
) -> list[str]:
    """Raise each usage warning once per month (bandwidth) or plan month (storage).

    Crossing several thresholds at once records all of them but emails only the highest.
    Returns the notice kinds raised now."""
    today = today or utc_today()
    sub = _current_vod(org)
    if sub is None:
        return []
    start, _end = month_bounds(sub, today)
    period_key = f"{sub.pk}:{start.isoformat()}"
    raised: list[str] = []
    recipients = billing_recipients(org) if notify else []
    for meter in meters(sub, today):
        if not meter.limit or meter.percent is None:
            continue
        crossed = [t for t in plans.usage_policy().warn_at if meter.percent >= t]
        new = []
        with tenant_context(org):
            for threshold in crossed:
                kind = f"{meter.key}_{threshold}"
                _notice, created = UsageNotice.objects.get_or_create(
                    kind=kind,
                    period_key=period_key,
                    defaults={"subscription": sub, "recipients": recipients},
                )
                if created:
                    new.append(threshold)
                    raised.append(kind)
        if new and notify:
            _send(
                org,
                "billing_usage_warning",
                recipients,
                {
                    "what": _LABELS.get(meter.key, meter.label.lower()),
                    "threshold": max(new),
                    "percent": meter.percent,
                    "used_gb": round(meter.used / GB, 1),
                    "limit_gb": round((meter.limit or 0) / GB, 1),
                    "grace": plans.usage_policy().bandwidth_grace_percent,
                    "is_bandwidth": meter.key == "bandwidth",
                    "plan_name": plans.plan_name("vod", sub.plan_id),
                },
            )
    if raised:
        cache.delete(f"bw-ok:{org.pk}")
        log.info("billing.usage_notice", org=str(org.pk), raised=raised)
    return raised


def warnings(org: Organization, today: date | None = None) -> list[dict[str, Any]]:
    """Usage notices of the current month, highest threshold per meter: the dashboard banner."""
    today = today or utc_today()
    sub = _current_vod(org)
    if sub is None:
        return []
    start, end = month_bounds(sub, today)
    period_key = f"{sub.pk}:{start.isoformat()}"
    best: dict[str, int] = {}
    for kind in UsageNotice.unscoped.filter(organization=org, period_key=period_key).values_list(
        "kind", flat=True
    ):
        metric, _, level = kind.rpartition("_")
        if metric in _LABELS and level.isdigit():
            best[metric] = max(best.get(metric, 0), int(level))
    grace = plans.usage_policy().bandwidth_grace_percent
    result = []
    for metric, threshold in sorted(best.items()):
        if metric == "bandwidth":
            if threshold >= 100:
                tail = (
                    f" Videos keep playing up to {grace}% over; then new views pause until you "
                    "add a top-up or the next month starts."
                    if grace is not None
                    else ""
                )
            else:
                tail = ""
            message = (
                f"You have used {threshold}% of this month's bandwidth (resets "
                f"{end:%d %b}).{tail}"
            )
        else:
            message = (
                "Your storage is full: uploads are paused, existing videos keep playing."
                if threshold >= 100
                else f"You have used {threshold}% of your storage."
            )
        result.append(
            {
                "metric": metric,
                "threshold": threshold,
                "level": "exceeded" if threshold >= 100 else "warning",
                "message": message,
            }
        )
    return result


def expiry_reminders(now: datetime | None = None, notify: bool = True) -> int:
    """Daily: email the owners and billing members 7 days and 1 day before a plan ends.

    Each reminder is sent once per end date; a renewal moves the end date, so the next reminders
    are sent again before the new one. Returns how many reminders were raised."""
    moment = now or timezone.now()
    count = 0
    due = Subscription.unscoped.filter(
        status__in=_CURRENT, expires_at__gt=moment, expires_at__lte=moment + timedelta(days=7)
    ).select_related("organization")
    for sub in due:
        days = sub.days_left(moment)
        steps = [7] if days > 1 else [7, 1]
        org = sub.organization
        period_key = f"{sub.pk}:{sub.expires_at.date().isoformat()}"
        new = []
        with tenant_context(org):
            for step in steps:
                _n, created = UsageNotice.objects.get_or_create(
                    kind=f"expiry_{step}",
                    period_key=period_key,
                    defaults={"subscription": sub},
                )
                if created:
                    new.append(step)
        if not new:
            continue
        count += len(new)
        if notify:
            catalog = "live" if sub.kind == Subscription.Kind.LIVE else "vod"
            _send(
                org,
                "billing_expiry_reminder",
                billing_recipients(org),
                {
                    "plan_name": plans.plan_name(catalog, sub.plan_id),
                    "kind": sub.get_kind_display().lower(),
                    "is_trial": sub.is_trial,
                    "days": days,
                    "expires_at": sub.expires_at.strftime("%d %B %Y"),
                },
            )
    return count
