"""Security policies: reusable OTP rules (``policyId`` in the OTP API).

**How a policy merges into an OTP request.** The policy fills in what the request leaves out; any
field the request sends wins, whole, over the policy's value for that field:

=====================  ============================  =========================================
OTP request field      Policy field                  Rule
=====================  ============================  =========================================
``ttl``                ``ttl``                       request, else policy, else the default
``whitelisthref``      ``domains``                   request list replaces the policy's
``ipGeo``              ``ip_geo``                    request object replaces the policy's
``annotate`` or        ``watermark`` or              either request field replaces the
``watermarkTemplateId`` ``watermark_template``        policy's watermark (layers or template)
``player``             ``player``                    request, else policy
``offline``            ``offline``                   request, else policy (see below)
=====================  ============================  =========================================

"Sends" means present and not null: an empty string or list is sent, so ``"whitelisthref": ""``
removes the policy's domain rule for that OTP. Viewer fields (``userId``, ``name``, ``email``) are
never part of a policy.

**Offline.** A policy may allow offline playback (``{"allowed": true, "rentalSeconds": n}``) only
when the DRM provider issues persistent licenses and the plan includes offline downloads
(``apps.license.drm.parse_offline``). Applied to an OTP, a policy's offline rule is dropped for a
video that is not packaged with DRM, while the same rule sent in the request is refused.
"""

from __future__ import annotations

from dataclasses import replace
from typing import TYPE_CHECKING, Any

from django.db import IntegrityError, transaction

from apps.core import audit
from apps.core.exceptions import ServiceError

from . import otp, rules, watermark
from .models import PlayerProfile, Policy, WatermarkTemplate

if TYPE_CHECKING:
    from django.http import HttpRequest

    from apps.accounts.models import Organization, User

    from .services import ClaimInput


def bad(code: str, message: str, status: int = 400) -> ServiceError:
    return ServiceError(code, message, status)


def _offline(value: Any, org: Organization) -> dict[str, Any]:
    from apps.license.drm import parse_offline

    return parse_offline(value, org)


def save_policy(
    org: Organization,
    policy: Policy | None,
    data: dict[str, Any],
    *,
    user: User | None = None,
    request: HttpRequest | None = None,
    via: str = "dashboard",
) -> Policy:
    """Create (``policy=None``) or update a policy from already-renamed fields:
    ``name, description, ttl, domains, ip_geo, watermark, watermark_template_id, player_id,
    offline``. Fields not in ``data`` are left as they are."""
    creating = policy is None
    if policy is None:
        if Policy.unscoped.filter(organization=org).count() >= Policy.MAX_PER_ORG:
            raise bad("policy_limit", f"Up to {Policy.MAX_PER_ORG} policies.", 409)
        policy = Policy(organization=org)
        if not str(data.get("name") or "").strip():
            raise bad("invalid_name", "Give the policy a name.")
    if "name" in data:
        name = " ".join(str(data["name"] or "").split())[:80]
        if not name:
            raise bad("invalid_name", "Give the policy a name.")
        policy.name = name
    if "description" in data:
        policy.description = str(data["description"] or "").strip()[:300]
    if "ttl" in data:
        ttl = data["ttl"]
        if ttl is not None and not otp.MIN_TTL <= int(ttl) <= otp.MAX_DYNAMIC_TTL:
            raise bad(
                "invalid_ttl", f"ttl is {otp.MIN_TTL} to {otp.MAX_DYNAMIC_TTL} seconds, or null."
            )
        policy.ttl = None if ttl is None else int(ttl)
    try:
        if "domains" in data:
            policy.domains = rules.parse_domains(data["domains"])
        if "ip_geo" in data:
            policy.ip_geo = rules.parse_ip_geo(data["ip_geo"])
    except rules.RuleError as exc:
        raise bad("invalid_rules", str(exc)) from exc
    if "watermark" in data:
        try:
            policy.watermark = watermark.parse(data["watermark"])
        except watermark.WatermarkError as exc:
            raise bad("invalid_watermark", str(exc)) from exc
    if "watermark_template_id" in data:
        template_id = data["watermark_template_id"]
        policy.watermark_template = None
        if template_id is not None:
            template = WatermarkTemplate.unscoped.filter(organization=org, pk=template_id).first()
            if template is None:
                raise bad(
                    "watermark_template_not_found", "No watermark template with this id.", 404
                )
            policy.watermark_template = template
    if policy.watermark and policy.watermark_template_id:
        raise bad("invalid_watermark", "Set watermark layers or a watermark template, not both.")
    if "player_id" in data:
        player_id = data["player_id"]
        policy.player = None
        if player_id is not None:
            profile = PlayerProfile.unscoped.filter(organization=org, pk=player_id).first()
            if profile is None:
                raise bad("player_not_found", "No player profile with this id.", 404)
            policy.player = profile
    if "offline" in data or creating:
        policy.offline = _offline(data.get("offline"), org)
    try:
        with transaction.atomic():
            policy.save()
    except IntegrityError as exc:
        raise bad("duplicate_name", "A policy with this name already exists.", 409) from exc
    audit.record(
        organization=org,
        action="policy.created" if creating else "policy.updated",
        actor=user,
        target=policy,
        request=request,
        name=policy.name,
        via=via,
    )
    return policy


def delete_policy(
    policy: Policy,
    *,
    user: User | None = None,
    request: HttpRequest | None = None,
    via: str = "dashboard",
) -> None:
    audit.record(
        organization=policy.organization,
        action="policy.deleted",
        actor=user,
        target=policy,
        request=request,
        name=policy.name,
        via=via,
    )
    policy.delete()


def _policy_id(value: Any) -> int:
    try:
        return int(str(value).strip())
    except (TypeError, ValueError):
        return 0


def apply(org: Organization, given: ClaimInput, ttl: int | None) -> tuple[ClaimInput, int | None]:
    """Merge the policy named by ``given.policy_id`` under the request's own fields.

    Returns the merged claim input and TTL. Raises ``policy_not_found`` for an unknown id or
    another organization's policy."""
    if given.policy_id in (None, ""):
        return given, ttl
    policy = (
        Policy.unscoped.filter(organization=org, pk=_policy_id(given.policy_id))
        .select_related("watermark_template")
        .first()
    )
    if policy is None:
        raise bad("policy_not_found", "No policy with this id.", 404)
    merged = replace(given)
    if merged.domains is None:
        merged.domains = list(policy.domains or [])
    if merged.ip_geo is None:
        merged.ip_geo = dict(policy.ip_geo or {})
    if merged.watermark is None and merged.watermark_template_id is None:
        if policy.watermark:
            merged.watermark = list(policy.watermark)
        elif policy.watermark_template_id:
            merged.watermark_template_id = policy.watermark_template_id
    if merged.player is None and policy.player_id:
        merged.player = policy.player_id
    if merged.offline is None and (policy.offline or {}).get("allowed"):
        merged.offline = dict(policy.offline)
        merged.extra = {**merged.extra, "offline_from_policy": True}
    if ttl is None and policy.ttl:
        ttl = policy.ttl
    return merged, ttl
