"""Usage metering, warnings, expiry reminders, the bandwidth grace rule and team seats."""

from __future__ import annotations

from collections.abc import Callable
from datetime import date, timedelta
from decimal import Decimal
from typing import Any

import pytest
from django.core import mail
from django.core.cache import cache
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import Invitation, Organization, User
from apps.analytics.models import BandwidthDaily
from apps.billing import metering
from apps.billing.models import Subscription, TopUp, UsageDaily, UsageNotice
from apps.billing.services import current_subscription, start_trial
from apps.core.roles import Role
from apps.core.tenancy import tenant_context
from workers.maintenance import expire_plans, rollup_usage

pytestmark = pytest.mark.django_db

GB = 1024**3


@pytest.fixture(autouse=True)
def _clear_cache() -> None:
    cache.clear()


def plan(org: Organization, **fields: Any) -> Subscription:
    now = timezone.now()
    values: dict[str, Any] = {
        "kind": Subscription.Kind.VOD,
        "plan_id": "starter",
        "status": Subscription.Status.ACTIVE,
        "starts_at": now - timedelta(days=10),
        "expires_at": now + timedelta(days=80),
        "bandwidth_gb": 100,
        "storage_gb": 100,
        "seats": 2,
        "billing_period": "quarterly",
        "amount_paid": Decimal("72"),
    }
    values.update(fields)
    with tenant_context(org):
        return Subscription.objects.create(organization=org, **values)


def delivered(org: Organization, day: date, gb: float) -> None:
    with tenant_context(org):
        BandwidthDaily.objects.update_or_create(day=day, defaults={"bytes": int(gb * GB)})


# ----------------------------------------------------------------------------- periods


def test_add_months_clips_to_month_end() -> None:
    assert metering.add_months(date(2026, 1, 31), 1) == date(2026, 2, 28)
    assert metering.add_months(date(2026, 11, 15), 3) == date(2027, 2, 15)
    assert metering.add_months(date(2024, 1, 31), 1) == date(2024, 2, 29)


def test_month_bounds_follow_the_plan_start(org: Organization) -> None:
    sub = plan(org)
    start_day = sub.starts_at.date()
    assert metering.month_bounds(sub, start_day) == (
        start_day,
        metering.add_months(start_day, 1),
    )
    later = metering.add_months(start_day, 2) + timedelta(days=3)
    assert metering.month_bounds(sub, later) == (
        metering.add_months(start_day, 2),
        metering.add_months(start_day, 3),
    )


def test_trial_is_a_single_period(org: Organization) -> None:
    trial = start_trial(org)
    start, end = metering.month_bounds(trial)
    assert (end - start).days == 30


# ----------------------------------------------------------------------------- rollup


def test_rollup_writes_usage_daily(org: Organization, other_org: Organization) -> None:
    plan(org)
    today = metering.utc_today()
    delivered(org, today, 2)
    delivered(org, today - timedelta(days=1), 3)
    assert rollup_usage() == 1  # other_org has no plan in force
    rows = {r.date: r for r in UsageDaily.unscoped.filter(organization=org)}
    assert rows[today].bandwidth_bytes == 2 * GB
    assert rows[today - timedelta(days=1)].bandwidth_bytes == 3 * GB
    assert not UsageDaily.unscoped.filter(organization=other_org).exists()
    # Run again after more playback: the same rows are updated, not duplicated.
    delivered(org, today, 5)
    rollup_usage()
    assert UsageDaily.unscoped.filter(organization=org).count() == 2
    assert UsageDaily.unscoped.get(organization=org, date=today).bandwidth_bytes == 5 * GB


def test_meters_add_past_rollups_to_live_today(org: Organization) -> None:
    sub = plan(org)
    today = metering.utc_today()
    with tenant_context(org):
        UsageDaily.objects.create(date=today - timedelta(days=2), bandwidth_bytes=10 * GB)
        # Before the plan's month: not counted.
        UsageDaily.objects.create(date=today - timedelta(days=40), bandwidth_bytes=50 * GB)
    delivered(org, today, 5)
    bandwidth, storage = metering.meters(sub)
    assert bandwidth.used == 15 * GB
    assert bandwidth.limit == 100 * GB
    assert bandwidth.percent == 15.0
    assert bandwidth.level == "ok"
    assert storage.key == "storage"
    assert storage.limit == 100 * GB


def test_overage_estimate_uses_plan_rates(org: Organization) -> None:
    sub = plan(org)
    with tenant_context(org):
        UsageDaily.objects.create(
            date=metering.utc_today() - timedelta(days=1), bandwidth_bytes=125 * GB
        )
    readings = metering.meters(sub)
    assert readings[0].level == "exceeded"
    estimate = metering.overage_estimate(sub, readings)
    line = estimate.lines[0]
    assert (line.over, line.rate, line.amount) == (
        Decimal("25.00"),
        Decimal("0.08"),
        Decimal("2.00"),
    )
    assert estimate.amount == Decimal("2.00")
    assert estimate.projected_amount >= estimate.amount
    assert "Nothing is charged automatically" in estimate.note


# ----------------------------------------------------------------------------- warnings


def test_threshold_emails_are_sent_once_per_month(
    org: Organization, owner: User, make_member: Callable[..., User]
) -> None:
    billing = make_member(org, Role.BILLING)
    make_member(org, Role.UPLOADER)
    plan(org)
    yesterday = metering.utc_today() - timedelta(days=1)
    delivered(org, yesterday, 85)
    rollup_usage()
    warnings = [m for m in mail.outbox if "bandwidth" in m.subject]
    assert len(warnings) == 1
    assert sorted(warnings[0].to) == sorted([owner.email, billing.email])
    assert "85" in warnings[0].body
    rollup_usage()
    assert len([m for m in mail.outbox if "bandwidth" in m.subject]) == 1

    delivered(org, yesterday, 101)
    rollup_usage()
    over = [m for m in mail.outbox if "bandwidth" in m.subject]
    assert len(over) == 2
    assert "100%" in over[-1].subject
    assert set(UsageNotice.unscoped.filter(organization=org).values_list("kind", flat=True)) == {
        "bandwidth_80",
        "bandwidth_100",
    }
    flags = metering.warnings(org)
    assert [(w["metric"], w["threshold"], w["level"]) for w in flags] == [
        ("bandwidth", 100, "exceeded")
    ]


def test_jumping_past_both_thresholds_sends_one_email(org: Organization, owner: User) -> None:
    plan(org)
    delivered(org, metering.utc_today() - timedelta(days=1), 150)
    rollup_usage()
    assert len([m for m in mail.outbox if "bandwidth" in m.subject]) == 1
    assert UsageNotice.unscoped.filter(organization=org).count() == 2


def test_me_shows_metered_bandwidth_and_warnings(
    owner_client: APIClient, org: Organization
) -> None:
    plan(org)
    delivered(org, metering.utc_today(), 90)
    metering.check_thresholds(org, notify=False)
    usage = owner_client.get("/api/app/me/").json()["active"]["usage"]
    assert usage["bandwidth_bytes"] == 90 * GB
    assert usage["bandwidth_limit_bytes"] == 100 * GB
    assert usage["warnings"][0]["metric"] == "bandwidth"
    assert usage["warnings"][0]["threshold"] == 80


# ----------------------------------------------------------------------------- grace rule


def test_playback_stops_only_past_the_grace(org: Organization) -> None:
    sub = plan(org)
    today = metering.utc_today()
    delivered(org, today, 115)  # 115 % of 100 GB: inside the 20 % grace
    assert metering.bandwidth_allowed(org.pk) is True
    cache.clear()
    delivered(org, today, 125)
    assert metering.bandwidth_allowed(org.pk) is False
    # A top-up lifts it again.
    start, end = metering.month_bounds(sub)
    with tenant_context(org):
        TopUp.objects.create(
            subscription=sub, kind="bandwidth", gb=100, valid_from=start, valid_until=end
        )
    cache.clear()
    assert metering.bandwidth_allowed(org.pk) is True


# ----------------------------------------------------------------------------- expiry


def test_expiry_task_expires_and_reminds_once(
    org: Organization, other_org: Organization, owner: User
) -> None:
    soon = plan(org, expires_at=timezone.now() + timedelta(days=6))
    lapsed = plan(
        other_org,
        starts_at=timezone.now() - timedelta(days=95),
        expires_at=timezone.now() - timedelta(minutes=1),
    )
    assert expire_plans() == 1
    lapsed.refresh_from_db()
    assert lapsed.status == "expired"
    reminders = [m for m in mail.outbox if "ends" in m.subject]
    assert len(reminders) == 1
    assert reminders[0].to == [owner.email]
    assert "in 6 days" in reminders[0].subject
    expire_plans()
    assert len([m for m in mail.outbox if "ends" in m.subject]) == 1

    # One day left: the 1-day reminder goes out once too.
    Subscription.unscoped.filter(pk=soon.pk).update(expires_at=timezone.now() + timedelta(hours=20))
    expire_plans()
    expire_plans()
    reminders = [m for m in mail.outbox if "ends" in m.subject]
    assert len(reminders) == 2
    assert "tomorrow" in reminders[-1].subject
    current = current_subscription(other_org)
    assert current is not None
    assert current.is_current is False


def test_expired_plan_stops_playback(org: Organization) -> None:
    from apps.playback.sessions import plan_in_force

    sub = plan(org, expires_at=timezone.now() + timedelta(seconds=1))
    assert plan_in_force(str(org.pk)) is True
    Subscription.unscoped.filter(pk=sub.pk).update(expires_at=timezone.now())
    expire_plans()  # also drops the cached answer
    assert plan_in_force(str(org.pk)) is False


# ----------------------------------------------------------------------------- seats


def _invite(client: APIClient, email: str) -> Any:
    return client.post(
        "/api/app/team/invitations/", {"email": email, "role": "uploader"}, format="json"
    )


def test_seat_limit_on_invites_and_accepting(owner_client: APIClient, org: Organization) -> None:
    plan(org, seats=2)  # the owner plus one
    assert _invite(owner_client, "a@example.com").status_code == 201
    full = _invite(owner_client, "b@example.com")
    assert full.status_code == 409
    assert full.json()["code"] == "seat_limit_reached"
    team = owner_client.get("/api/app/team/").json()
    assert (team["seats_used"], team["seat_limit"]) == (2, 2)
    summary = owner_client.get("/api/app/billing/summary/").json()
    assert summary["seats"] == {"used": 2, "limit": 2}

    # The plan shrinks to one seat while the invitation is pending: accepting is refused.
    Subscription.unscoped.filter(organization=org).update(seats=1)
    invitee = User.objects.create_user("a@example.com", "pw")
    from apps.accounts.services import TeamError, accept_invitation

    invite = Invitation.objects.get(email="a@example.com")
    with pytest.raises(TeamError) as exc:
        accept_invitation(invite, invitee)
    assert exc.value.code == "seat_limit_reached"
    # With the seat back, the invitation (which already holds it) is accepted.
    Subscription.unscoped.filter(organization=org).update(seats=2)
    assert accept_invitation(invite, invitee).organization == org


def test_live_plan_seats_count(org: Organization) -> None:
    from apps.billing.services import seat_limit

    plan(org, seats=2)
    plan(org, kind=Subscription.Kind.LIVE, plan_id="live-scale", seats=15)
    assert seat_limit(org) == 15
