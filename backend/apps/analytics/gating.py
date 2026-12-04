"""Which analytics and piracy features an organization's plan includes (``plans.json``).

Gated features and the dashboard tabs they cover:

=====================  =======================================================  ==============
Feature (plans.json)   Covers                                                   First plan
=====================  =======================================================  ==============
``perUser``            Watch-time per user tab, ``GET /v1/analytics/users/..``  Growth
``piracy``             Blocked playback tab, piracy tracker                     Growth
``watchRules``         Watch-time rules                                         Scale
``analyticsRetention`` How far back analytics reach (30 days on Starter)        -
=====================  =======================================================  ==============

The trial includes every feature except those it ``excludes``. An organization with no plan at
all gets none of the gated features. Everything else (overview, bandwidth, video usage, views,
per-video views, devices) is on every plan.
"""

from __future__ import annotations

import re
from typing import TYPE_CHECKING, Any

from apps.billing.plans import load_plans
from apps.billing.services import TRIAL_PLAN_ID, current_subscription

if TYPE_CHECKING:
    from apps.accounts.models import Organization

PER_USER = "perUser"
PIRACY = "piracy"
WATCH_RULES = "watchRules"
GATED = (PER_USER, PIRACY, WATCH_RULES)
TRIAL_RETENTION_DAYS = 90
NO_PLAN_RETENTION_DAYS = 30
UNLIMITED_RETENTION_DAYS = 3650


def _vod_plans() -> list[dict[str, Any]]:
    plans: list[dict[str, Any]] = load_plans()["catalogs"]["vod"]["plans"]
    return plans


def features(org: Organization) -> dict[str, Any]:
    """Feature values of the organization's plan (current, else most recent)."""
    subscription = current_subscription(org)
    if subscription is None:
        return {}
    excluded = set(subscription.excluded_features or [])
    if subscription.plan_id == TRIAL_PLAN_ID:
        keys = {k for plan in _vod_plans() for k in plan.get("features", {})}
        values: dict[str, Any] = {k: True for k in keys}
        values["analyticsRetention"] = f"{TRIAL_RETENTION_DAYS} days"
    else:
        plan = next((p for p in _vod_plans() if p["id"] == subscription.plan_id), None)
        values = dict(plan.get("features", {})) if plan else {}
    return {k: v for k, v in values.items() if k not in excluded}


def has(org: Organization, feature: str) -> bool:
    return bool(features(org).get(feature))


def required_plan(feature: str) -> dict[str, str] | None:
    """The first plan (cheapest) that includes a feature, for the upgrade prompt."""
    for plan in _vod_plans():
        if plan.get("features", {}).get(feature):
            return {"id": str(plan["id"]), "name": str(plan["name"])}
    return None


def retention_days(org: Organization) -> int:
    value = features(org).get("analyticsRetention")
    if value is None:
        return NO_PLAN_RETENTION_DAYS
    match = re.match(r"^\s*(\d+)\s*(day|month|year)s?\s*$", str(value), re.I)
    if not match:  # "Custom" (Enterprise)
        return UNLIMITED_RETENTION_DAYS
    amount, unit = int(match.group(1)), match.group(2).lower()
    return amount * {"day": 1, "month": 31, "year": 366}[unit]
