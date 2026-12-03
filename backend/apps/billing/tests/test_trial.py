from __future__ import annotations

from datetime import timedelta

import pytest
from django.utils import timezone

from apps.accounts.models import Organization
from apps.billing.models import Subscription
from apps.billing.plans import load_plans, plan_terms, trial_terms
from apps.billing.services import current_subscription, expire_lapsed, start_trial
from workers.maintenance import expire_plans

pytestmark = pytest.mark.django_db


def test_trial_terms_come_from_plans_json() -> None:
    terms = trial_terms()
    raw = load_plans()["trial"]
    assert terms.days == raw["days"] == 30
    assert (terms.bandwidth_gb, terms.max_videos) == (5, 4)
    assert terms.excluded_features == ("fairplay",)


def test_plan_terms_lookup() -> None:
    assert plan_terms("growth").seats == 5
    with pytest.raises(KeyError):
        plan_terms("nope")


def test_start_trial_is_idempotent(org: Organization) -> None:
    first = start_trial(org)
    assert start_trial(org).pk == first.pk
    assert Subscription.unscoped.filter(organization=org).count() == 1


def test_expiry_job_marks_lapsed_trials(org: Organization, other_org: Organization) -> None:
    lapsed = start_trial(org)
    Subscription.unscoped.filter(pk=lapsed.pk).update(
        expires_at=timezone.now() - timedelta(seconds=1)
    )
    running = start_trial(other_org)
    assert expire_plans() == 1
    lapsed.refresh_from_db()
    running.refresh_from_db()
    assert (lapsed.status, running.status) == ("expired", "trialing")
    assert expire_lapsed() == 0
    current = current_subscription(org)
    assert current is not None
    assert current.is_current is False


def test_days_left_rounds_up(org: Organization) -> None:
    sub = start_trial(org)
    now = sub.expires_at - timedelta(days=2, hours=3)
    assert sub.days_left(now) == 3
    assert sub.days_left(sub.expires_at + timedelta(days=1)) == 0
