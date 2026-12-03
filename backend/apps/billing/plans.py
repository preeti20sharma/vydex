"""Plan terms, read from the repository-root ``plans.json``.

The marketing site's pricing pages are built from the same file, so the trial and the plans that
people read about are exactly the ones the backend grants. Phase 9 adds paid plans on top.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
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
