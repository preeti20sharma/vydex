"""Who may stream live, and with which features (``plans.json``, catalog ``live``).

Live needs a current live subscription (``Subscription.kind == "live"``), or the free trial,
which includes every live feature. The features a live plan can leave out:

============  =================================================  ===============
Feature       Covers                                             First live plan
============  =================================================  ===============
``latency``   ``latency_mode: low``                              Live Growth
``dvr``       DVR (rewind while live)                            Live Starter
``recording`` Record to VOD                                      Live Starter
``chat``      Chat (any mode other than ``off``)                 Live Starter
``polls``     Polls and quizzes                                  Live Growth
============  =================================================  ===============
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import TYPE_CHECKING, Any

from django.core.cache import cache

from apps.billing.models import Subscription
from apps.billing.plans import load_plans
from apps.billing.services import TRIAL_PLAN_ID, current_subscription
from apps.core.exceptions import ServiceError

if TYPE_CHECKING:
    from apps.accounts.models import Organization

LATENCY = "latency"
DVR = "dvr"
RECORDING = "recording"
CHAT = "chat"
POLLS = "polls"
GATED = (LATENCY, DVR, RECORDING, CHAT, POLLS)
CACHE_SECONDS = 60


@dataclass(frozen=True)
class LiveAccess:
    allowed: bool
    plan_id: str | None = None
    plan_name: str | None = None
    trial: bool = False
    expires_at: Any = None
    features: dict[str, bool] = field(default_factory=dict)
    concurrent_viewers: int | None = None

    def has(self, feature: str) -> bool:
        return bool(self.allowed and self.features.get(feature))

    def as_dict(self) -> dict[str, Any]:
        return {
            "allowed": self.allowed,
            "plan_id": self.plan_id,
            "plan_name": self.plan_name,
            "trial": self.trial,
            "expires_at": self.expires_at,
            "features": {k: bool(self.features.get(k)) for k in GATED},
            "concurrent_viewers": self.concurrent_viewers,
            "required_plan": required_plan(),
        }


def _live_plans() -> list[dict[str, Any]]:
    plans: list[dict[str, Any]] = load_plans()["catalogs"]["live"]["plans"]
    return plans


def required_plan(feature: str | None = None) -> dict[str, str] | None:
    """The cheapest live plan, or the cheapest that includes ``feature``."""
    for plan in _live_plans():
        if feature is None or plan.get("features", {}).get(feature):
            return {"id": str(plan["id"]), "name": str(plan["name"])}
    return None


def access(org: Organization) -> LiveAccess:
    """The organization's live plan: a live subscription in force, else a running trial."""
    live = current_subscription(org, Subscription.Kind.LIVE)
    if live is not None and live.is_current:
        plan = next((p for p in _live_plans() if p["id"] == live.plan_id), None)
        values = {k: bool(v) for k, v in (plan or {}).get("features", {}).items()}
        for excluded in live.excluded_features or []:
            values.pop(excluded, None)
        limit = ((plan or {}).get("limits") or {}).get("concurrentViewers")
        return LiveAccess(
            allowed=True,
            plan_id=live.plan_id,
            plan_name=str((plan or {}).get("name") or live.plan_id),
            expires_at=live.expires_at,
            features=values,
            concurrent_viewers=int(limit) if limit else None,
        )
    vod = current_subscription(org)
    if vod is not None and vod.is_current and vod.plan_id == TRIAL_PLAN_ID:
        keys = {k for plan in _live_plans() for k in plan.get("features", {})}
        excluded = set(vod.excluded_features or [])
        return LiveAccess(
            allowed=True,
            plan_id=TRIAL_PLAN_ID,
            plan_name="Free trial",
            trial=True,
            expires_at=vod.expires_at,
            features={k: True for k in keys if k not in excluded},
        )
    return LiveAccess(allowed=False)


def allowed(org_id: Any) -> bool:
    """Cached for a minute: asked by the ingest auth hook and every live playback session."""
    from apps.accounts.models import Organization

    key = f"live-ok:{org_id}"
    cached = cache.get(key)
    if cached is not None:
        return bool(cached)
    org = Organization.objects.filter(pk=org_id, is_active=True).first()
    ok = bool(org and access(org).allowed)
    cache.set(key, ok, timeout=CACHE_SECONDS)
    return ok


def require(org: Organization) -> LiveAccess:
    """The live plan, or a 402 ``live_unavailable``."""
    result = access(org)
    if not result.allowed:
        plan = required_plan()
        name = plan["name"] if plan else "a live plan"
        raise ServiceError(
            "live_unavailable",
            f"Live streaming needs a live plan (from {name}) or the free trial.",
            402,
        )
    return result


def require_feature(result: LiveAccess, feature: str, label: str) -> None:
    if not result.has(feature):
        plan = required_plan(feature)
        name = plan["name"] if plan else "a higher live plan"
        raise ServiceError(
            "plan_feature_unavailable", f"{label} needs the {name} plan or higher.", 402
        )
