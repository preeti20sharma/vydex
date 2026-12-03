"""Subscription lifecycle used by signup (trial) and the daily expiry job."""

from __future__ import annotations

from datetime import datetime, timedelta

from django.db.models import Case, IntegerField, Value, When
from django.utils import timezone

from apps.accounts.models import Organization
from apps.core.tenancy import tenant_context

from .models import Subscription
from .plans import trial_terms

TRIAL_PLAN_ID = "trial"
_CURRENT = [Subscription.Status.TRIALING, Subscription.Status.ACTIVE]


def start_trial(org: Organization) -> Subscription:
    """Give a new organization the free trial described in plans.json. Idempotent."""
    with tenant_context(org):
        existing = Subscription.objects.filter(kind=Subscription.Kind.VOD).first()
        if existing is not None:
            return existing
        terms = trial_terms()
        now = timezone.now()
        return Subscription.objects.create(
            organization=org,
            kind=Subscription.Kind.VOD,
            plan_id=TRIAL_PLAN_ID,
            status=Subscription.Status.TRIALING,
            starts_at=now,
            expires_at=now + timedelta(days=terms.days),
            bandwidth_gb=terms.bandwidth_gb,
            storage_gb=terms.storage_gb,
            max_videos=terms.max_videos,
            seats=terms.seats,
            excluded_features=list(terms.excluded_features),
        )


def current_subscription(
    org: Organization, kind: str = Subscription.Kind.VOD
) -> Subscription | None:
    """The trial or plan in force, or else the most recent one that has ended."""
    in_force_first = Case(
        When(status__in=_CURRENT, then=Value(0)), default=Value(1), output_field=IntegerField()
    )
    return (
        Subscription.unscoped.filter(organization=org, kind=kind)
        .order_by(in_force_first, "-starts_at")
        .first()
    )


def expire_lapsed(now: datetime | None = None) -> int:
    """Mark trials and plans whose end date has passed as expired. Returns how many changed."""
    moment = now or timezone.now()
    return Subscription.unscoped.filter(status__in=_CURRENT, expires_at__lte=moment).update(
        status=Subscription.Status.EXPIRED, updated_at=moment
    )
