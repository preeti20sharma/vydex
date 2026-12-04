"""What the dashboard's Billing page shows: the catalog with prices for this organization, and
each subscription with its meters and overage estimate."""

from __future__ import annotations

from decimal import ROUND_HALF_UP, Decimal
from typing import TYPE_CHECKING, Any

from apps.core.exceptions import ServiceError

from . import metering, plans, services
from .models import Invoice, Subscription, TopUp

if TYPE_CHECKING:
    from apps.accounts.models import Organization

CENT = Decimal("0.01")


def provider_info() -> dict[str, Any]:
    from .providers import get_provider

    provider = get_provider()
    return {"name": provider.name, "label": provider.label, "instant": provider.instant}


def _section(org: Organization, catalog: str) -> dict[str, Any]:
    data = plans.load_plans()["catalogs"][catalog]
    kind = Subscription.Kind.LIVE if catalog == "live" else Subscription.Kind.VOD
    current = services.current_subscription(org, kind)
    current_id = current.plan_id if current is not None and current.is_current else None
    paid_in_force = current is not None and current.is_current and not current.is_trial
    lite = data.get("lite")
    return {
        "title": str(data.get("navLabel") or data.get("title") or catalog),
        "limits": [
            {
                "key": row["key"],
                "label": row["label"],
                "unit": row["unit"],
                "tooltip": row["tooltip"],
            }
            for row in data["limits"]
        ],
        "plans": [
            {
                "id": p["id"],
                "name": p["name"],
                "tagline": p["tagline"],
                "highlighted": bool(p.get("highlighted")),
                "prices": {k: p["prices"].get(k) for k in ("quarterly", "yearly")},
                "limits": p["limits"],
                "overage": p.get("overage") or {},
                "current": p["id"] == current_id,
            }
            for p in data["plans"]
        ],
        "lite": (
            {
                "id": lite["id"],
                "name": lite["name"],
                "tagline": lite["tagline"],
                "price": lite["price"],
                "days": lite["days"],
                "limits": lite["limits"],
                "note": lite["note"],
                "available": not paid_in_force,
            }
            if lite
            else None
        ),
    }


def _packs(org: Organization) -> list[dict[str, Any]]:
    packs = []
    for pack in plans.topup_packs():
        what = "bandwidth this month" if pack.kind == TopUp.Kind.BANDWIDTH else "storage"
        item: dict[str, Any] = {
            "id": pack.id,
            "kind": pack.kind,
            "gb": pack.gb,
            "price": None,
            "description": f"{pack.gb:,} GB of {what}",
            "available": False,
            "reason": "",
        }
        try:
            q = services.quote_topup(org, pack.id)
            item.update(price=q.subtotal, available=True, description=q.summary)
        except ServiceError as exc:
            item["reason"] = str(exc.detail)
        packs.append(item)
    return packs


def catalog_for(org: Organization) -> dict[str, Any]:
    raw = plans.load_plans()
    return {
        "currency": raw["currency"],
        "periods": [
            {"id": key, "label": value["label"], "months": value["months"]}
            for key, value in plans.periods().items()
        ],
        "provider": provider_info(),
        "usage_policy": {
            "warn_at": list(plans.usage_policy().warn_at),
            "bandwidth_grace_percent": plans.usage_policy().bandwidth_grace_percent,
            "summary": plans.usage_policy().summary,
        },
        "vod": _section(org, "vod"),
        "live": _section(org, "live"),
        "topups": {"summary": plans.topup_summary(), "packs": _packs(org)},
    }


def subscription_payload(sub: Subscription) -> dict[str, Any]:
    catalog = "live" if sub.kind == Subscription.Kind.LIVE else "vod"
    readings = metering.meters(sub) if sub.is_current else []
    overage = metering.overage_estimate(sub, readings) if readings and not sub.is_trial else None
    today = metering.utc_today()
    topups = TopUp.unscoped.filter(subscription=sub, valid_until__gt=today).order_by("valid_from")
    return {
        "id": sub.pk,
        "kind": sub.kind,
        "plan_id": sub.plan_id,
        "plan_name": plans.plan_name(catalog, sub.plan_id),
        "status": sub.status,
        "is_trial": sub.is_trial,
        "is_current": sub.is_current,
        "starts_at": sub.starts_at,
        "expires_at": sub.expires_at,
        "days_left": sub.days_left(),
        "billing_period": sub.billing_period,
        "seats": sub.seats,
        "meters": [vars(m) for m in readings],
        "overage": (
            {
                "currency": overage.currency,
                "amount": overage.amount.quantize(CENT, ROUND_HALF_UP),
                "projected_amount": overage.projected_amount.quantize(CENT, ROUND_HALF_UP),
                "note": overage.note,
                "lines": [vars(line) for line in overage.lines],
            }
            if overage is not None
            else None
        ),
        "topups": list(topups),
    }


def summary_for(org: Organization) -> dict[str, Any]:
    from apps.accounts.services import seats_used

    return {
        "currency": plans.load_plans()["currency"],
        "subscriptions": [subscription_payload(s) for s in services.current_subscriptions(org)],
        "warnings": metering.warnings(org),
        "seats": {"used": seats_used(org), "limit": services.seat_limit(org)},
        "open_invoices": Invoice.unscoped.filter(
            organization=org, status=Invoice.Status.OPEN
        ).count(),
    }


def me_usage(org: Organization, storage_bytes: int, videos: int) -> dict[str, Any]:
    """The sidebar meters and banner flags for ``/api/app/me/``."""
    sub = services.current_subscription(org)
    bandwidth = bandwidth_limit = storage_limit = 0
    period_end = None
    if sub is not None:
        storage_limit = metering.storage_limit_gb(sub) * metering.GB
        bandwidth_limit = metering.bandwidth_limit_gb(sub) * metering.GB
        if sub.is_current:
            start, period_end = metering.month_bounds(sub)
            bandwidth = metering.bandwidth_between(org, start, period_end)
    return {
        "storage_bytes": storage_bytes,
        "videos": videos,
        "bandwidth_bytes": bandwidth,
        "bandwidth_limit_bytes": bandwidth_limit,
        "storage_limit_bytes": storage_limit,
        "period_end": period_end,
        "warnings": metering.warnings(org),
    }
