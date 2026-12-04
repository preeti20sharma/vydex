"""Plan terms, read from the repository-root ``plans.json``.

The marketing site's pricing pages are built from the same file, so the trial and the plans that
people read about are exactly the ones the backend grants. Phase 9 adds paid plans on top.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from decimal import Decimal
from functools import lru_cache
from pathlib import Path
from typing import Any

from django.conf import settings

_CANDIDATES = (
    Path(__file__).resolve().parents[3] / "plans.json",  # repo checkout: <repo>/plans.json
    Path(__file__).resolve().parents[2] / "plans.json",  # docker image: /app/plans.json
)


@dataclass(frozen=True)
class TrialTerms:
    days: int
    bandwidth_gb: int
    storage_gb: int
    max_videos: int | None
    seats: int
    excluded_features: tuple[str, ...]


@lru_cache(maxsize=1)
def load_plans() -> dict[str, Any]:
    configured = getattr(settings, "PLANS_FILE", "")
    paths = (Path(configured),) if configured else _CANDIDATES
    for path in paths:
        if path.is_file():
            data: dict[str, Any] = json.loads(path.read_text(encoding="utf-8"))
            return data
    raise FileNotFoundError(f"plans.json not found (looked in {', '.join(map(str, paths))})")


def trial_terms() -> TrialTerms:
    trial = load_plans()["trial"]
    limits = trial["limits"]
    return TrialTerms(
        days=int(trial["days"]),
        bandwidth_gb=int(limits["bandwidthGB"]),
        storage_gb=int(limits["storageGB"]),
        max_videos=int(limits["videos"]) if "videos" in limits else None,
        seats=int(limits.get("seats", 1)),
        excluded_features=tuple(trial.get("excludes", ())),
    )


@dataclass(frozen=True)
class PlanTerms:
    plan_id: str
    name: str
    bandwidth_gb: int
    storage_gb: int
    seats: int


def plan_terms(plan_id: str, catalog: str = "vod") -> PlanTerms:
    for plan in load_plans()["catalogs"][catalog]["plans"]:
        if plan["id"] == plan_id:
            limits = plan["limits"]
            return PlanTerms(
                plan_id=plan_id,
                name=plan["name"],
                bandwidth_gb=int(limits["bandwidthGB"]),
                storage_gb=int(limits["storageGB"]),
                seats=int(limits["seats"]),
            )
    raise KeyError(f"No plan {plan_id!r} in the {catalog} catalog of plans.json")


# ----------------------------------------------------------------------------- paid plans (phase 9)

CATALOGS = ("vod", "live")
LITE_PLAN_ID = "lite"


@dataclass(frozen=True)
class Offer:
    """A plan someone can buy: its limits, overage rates and the price for one billing period."""

    catalog: str
    plan_id: str
    name: str
    period: str  # quarterly | yearly | lite
    price: Decimal | None  # None: custom pricing, talk to sales
    months: int  # 0 for Lite, which runs for ``days``
    days: int
    bandwidth_gb: int | None
    storage_gb: int | None
    seats: int | None
    overage: dict[str, Decimal | None]
    limits: dict[str, int | None]


def periods() -> dict[str, dict[str, Any]]:
    result: dict[str, dict[str, Any]] = load_plans()["periods"]
    return result


def _int_or_none(value: Any) -> int | None:
    return None if value is None else int(value)


def _money(value: Any) -> Decimal | None:
    return None if value is None else Decimal(str(value))


def offer(catalog: str, plan_id: str, period: str) -> Offer:
    """The terms of ``plan_id`` bought for ``period``. Raises KeyError for unknown ids."""
    if catalog not in CATALOGS:
        raise KeyError(f"No catalog {catalog!r}")
    data = load_plans()["catalogs"][catalog]
    lite = data.get("lite")
    if lite and plan_id == lite["id"]:
        limits = lite["limits"]
        return Offer(
            catalog=catalog,
            plan_id=plan_id,
            name=str(lite["name"]),
            period=LITE_PLAN_ID,
            price=_money(lite["price"]),
            months=0,
            days=int(lite["days"]),
            bandwidth_gb=_int_or_none(limits.get("bandwidthGB")),
            storage_gb=_int_or_none(limits.get("storageGB")),
            seats=_int_or_none(limits.get("seats")),
            overage={k: _money(v) for k, v in (lite.get("overage") or {}).items()},
            limits={k: _int_or_none(v) for k, v in limits.items()},
        )
    if period not in periods():
        raise KeyError(f"No billing period {period!r}")
    for plan in data["plans"]:
        if plan["id"] == plan_id:
            limits = plan["limits"]
            months = int(periods()[period]["months"])
            return Offer(
                catalog=catalog,
                plan_id=plan_id,
                name=str(plan["name"]),
                period=period,
                price=_money(plan["prices"].get(period)),
                months=months,
                days=0,
                bandwidth_gb=_int_or_none(limits.get("bandwidthGB")),
                storage_gb=_int_or_none(limits.get("storageGB")),
                seats=_int_or_none(limits.get("seats")),
                overage={k: _money(v) for k, v in (plan.get("overage") or {}).items()},
                limits={k: _int_or_none(v) for k, v in limits.items()},
            )
    raise KeyError(f"No plan {plan_id!r} in the {catalog} catalog of plans.json")


def plan_name(catalog: str, plan_id: str) -> str:
    """Display name for a plan id; the trial and unknown ids fall back to something readable."""
    if plan_id == "trial":
        return "Free trial"
    data = load_plans()["catalogs"].get(catalog) or {}
    lite = data.get("lite")
    if lite and lite["id"] == plan_id:
        return str(lite["name"])
    for plan in data.get("plans", []):
        if plan["id"] == plan_id:
            return str(plan["name"])
    return plan_id.replace("-", " ").title()


def overage_rates(catalog: str, plan_id: str) -> dict[str, Decimal | None]:
    """Overage prices per GB (or hour) of a plan; empty for the trial and unknown plans."""
    data = load_plans()["catalogs"].get(catalog) or {}
    lite = data.get("lite")
    if lite and lite["id"] == plan_id:
        return {k: _money(v) for k, v in (lite.get("overage") or {}).items()}
    for plan in data.get("plans", []):
        if plan["id"] == plan_id:
            return {k: _money(v) for k, v in (plan.get("overage") or {}).items()}
    return {}


def plan_limits(catalog: str, plan_id: str) -> dict[str, int | None]:
    data = load_plans()["catalogs"].get(catalog) or {}
    lite = data.get("lite")
    if lite and lite["id"] == plan_id:
        return {k: _int_or_none(v) for k, v in lite["limits"].items()}
    for plan in data.get("plans", []):
        if plan["id"] == plan_id:
            return {k: _int_or_none(v) for k, v in plan["limits"].items()}
    return {}


@dataclass(frozen=True)
class Pack:
    id: str
    kind: str  # bandwidth | storage
    gb: int


def topup_packs() -> list[Pack]:
    packs = (load_plans().get("topups") or {}).get("packs") or []
    return [Pack(id=str(p["id"]), kind=str(p["kind"]), gb=int(p["gb"])) for p in packs]


def topup_summary() -> str:
    return str((load_plans().get("topups") or {}).get("summary") or "")


def pack(pack_id: str) -> Pack:
    for item in topup_packs():
        if item.id == pack_id:
            return item
    raise KeyError(f"No top-up pack {pack_id!r} in plans.json")


@dataclass(frozen=True)
class UsagePolicy:
    warn_at: tuple[int, ...]
    bandwidth_grace_percent: int | None  # None: playback is never paused for bandwidth
    summary: str


def usage_policy() -> UsagePolicy:
    data = load_plans().get("usagePolicy") or {}
    grace = data.get("bandwidthGracePercent")
    return UsagePolicy(
        warn_at=tuple(sorted(int(x) for x in data.get("warnAt", [80, 100]))),
        bandwidth_grace_percent=None if grace is None else int(grace),
        summary=str(data.get("summary") or ""),
    )
