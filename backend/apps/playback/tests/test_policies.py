"""Security policies: dashboard CRUD, and how a policy merges into an OTP request."""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

import pytest
from rest_framework.test import APIClient

from apps.accounts.models import Organization, User
from apps.core.models import AuditLog
from apps.core.roles import Role
from apps.playback import otp
from apps.playback.models import PlayerProfile, Policy, WatermarkTemplate

from .conftest import Packaged

pytestmark = pytest.mark.django_db
URL = "/api/app/policies/"
LAYER = {"type": "moving", "text": "{email}", "color": "#FFFFFF", "opacity": 0.5, "size": 14}


def make_policy(org: Organization, **fields: Any) -> Policy:
    fields.setdefault("name", "Course pages")
    return Policy.unscoped.create(organization=org, **fields)


def claims_of(server: APIClient, video_id: str, **body: Any) -> dict[str, Any]:
    response = server.post(f"/v1/videos/{video_id}/otp", body, format="json")
    assert response.status_code == 200, response.content
    claims = otp.lookup(response.json()["otp"])
    assert claims is not None
    return claims


# ----------------------------------------------------------------------------- merge into OTPs


def test_policy_fills_in_what_the_request_leaves_out(
    server: APIClient, packaged: Packaged, plan: Organization
) -> None:
    player = PlayerProfile.unscoped.create(organization=plan, name="P", options={})
    policy = make_policy(
        plan,
        ttl=900,
        domains=["lms.example.com"],
        ip_geo={"allow": ["IN"]},
        watermark=[LAYER],
        player=player,
    )
    claims = claims_of(server, packaged.video.public_id, policyId=str(policy.pk), userId="u1")
    assert claims["domains"] == ["lms.example.com"]
    assert claims["ipGeo"] == {"allow": ["IN"]}
    assert claims["watermark"][0]["text"] == "{email}"
    assert claims["player"] == player.pk
    assert claims["policy"] == str(policy.pk)
    assert claims["userId"] == "u1"


def test_fields_the_request_sends_win(
    server: APIClient, packaged: Packaged, plan: Organization
) -> None:
    template = WatermarkTemplate.unscoped.create(organization=plan, name="T", layers=[LAYER])
    policy = make_policy(
        plan, domains=["lms.example.com"], ip_geo={"allow": ["IN"]}, watermark_template=template
    )
    claims = claims_of(
        server,
        packaged.video.public_id,
        policyId=policy.pk,
        whitelisthref="shop.example.com",
        ipGeo={"block": ["FR"]},
        annotate=[{"type": "static", "text": "Mine", "x": 0.1, "y": 0.1}],
    )
    assert claims["domains"] == ["shop.example.com"]
    assert claims["ipGeo"] == {"block": ["FR"]}  # replaced whole, not merged key by key
    assert [layer["text"] for layer in claims["watermark"]] == ["Mine"]

    # An empty value is sent, so it clears the policy's rule; the template applies when no
    # watermark field is sent.
    cleared = claims_of(server, packaged.video.public_id, policyId=policy.pk, whitelisthref="")
    assert cleared["domains"] == []
    assert cleared["ipGeo"] == {"allow": ["IN"]}
    assert cleared["watermark"][0]["text"] == "{email}"


def test_policy_ttl_and_request_ttl(
    server: APIClient, packaged: Packaged, plan: Organization, monkeypatch: pytest.MonkeyPatch
) -> None:
    ttls: list[int] = []
    real_issue = otp.issue

    def issue(claims: dict[str, Any], ttl: int) -> str:
        ttls.append(ttl)
        return real_issue(claims, ttl)

    monkeypatch.setattr(otp, "issue", issue)
    policy = make_policy(plan, ttl=900)
    plain = make_policy(plan, name="No TTL")
    claims_of(server, packaged.video.public_id, policyId=policy.pk)
    claims_of(server, packaged.video.public_id, policyId=policy.pk, ttl=60)
    claims_of(server, packaged.video.public_id, policyId=plain.pk)
    assert ttls == [900, 60, 300]


def test_unknown_or_foreign_policy_is_404(
    server: APIClient, packaged: Packaged, other_org: Organization
) -> None:
    foreign = make_policy(other_org)
    url = f"/v1/videos/{packaged.video.public_id}/otp"
    for policy_id in (str(foreign.pk), "999", "abc"):
        response = server.post(url, {"policyId": policy_id}, format="json")
        assert response.status_code == 404
        assert response.json()["code"] == "policy_not_found"


def test_offline_stays_refused(server: APIClient, packaged: Packaged, plan: Organization) -> None:
    policy = make_policy(plan)
    response = server.post(
        f"/v1/videos/{packaged.video.public_id}/otp",
        {"policyId": policy.pk, "offline": {"allowed": True}},
        format="json",
    )
    assert response.json()["code"] == "offline_unavailable"


# ----------------------------------------------------------------------------- dashboard


def test_dashboard_crud(owner_client: APIClient, plan: Organization) -> None:
    template = WatermarkTemplate.unscoped.create(organization=plan, name="T", layers=[LAYER])
    created = owner_client.post(
        URL,
        {
            "name": "Members",
            "ttl": 600,
            "domains": "members.example.com",
            "ip_geo": {"block": ["fr"]},
            "watermark_template": template.pk,
        },
        format="json",
    )
    assert created.status_code == 201, created.content
    policy = created.json()
    assert policy["domains"] == ["members.example.com"]
    assert policy["ip_geo"] == {"block": ["FR"]}
    assert policy["watermark_template"] == template.pk
    assert policy["offline"] == {"allowed": False}
    pk = policy["id"]

    both = owner_client.patch(f"{URL}{pk}/", {"watermark": [LAYER]}, format="json")
    assert both.json()["code"] == "invalid_watermark"
    patched = owner_client.patch(
        f"{URL}{pk}/", {"watermark": [LAYER], "watermark_template": None}, format="json"
    )
    assert patched.status_code == 200, patched.content
    assert patched.json()["watermark"][0]["text"] == "{email}"
    assert owner_client.get(f"{URL}{pk}/").json()["name"] == "Members"
    assert owner_client.get(URL).json()[0]["id"] == pk

    for body, code in [
        ({"name": "Members"}, "duplicate_name"),
        ({"name": "x", "ip_geo": {"allow": ["India"]}}, "invalid_rules"),
        ({"name": "x", "player": 999}, "player_not_found"),
        ({"name": "x", "offline": {"allowed": True}}, "offline_unavailable"),
        ({"name": "x", "ttl": 5}, "invalid"),
    ]:
        assert owner_client.post(URL, body, format="json").json()["code"] == code, body

    assert owner_client.delete(f"{URL}{pk}/").status_code == 204
    actions = list(AuditLog.unscoped.values_list("action", flat=True))
    assert {"policy.created", "policy.updated", "policy.deleted"} <= set(actions)


def test_dashboard_permissions_and_tenancy(
    owner_client: APIClient,
    plan: Organization,
    other_org: Organization,
    make_member: Callable[..., User],
) -> None:
    policy = make_policy(plan)
    uploader = APIClient()
    uploader.force_login(make_member(plan, Role.UPLOADER))
    assert uploader.get(URL).status_code == 200  # reading needs view rights only
    assert uploader.post(URL, {"name": "Mine"}, format="json").status_code == 403
    assert uploader.delete(f"{URL}{policy.pk}/").status_code == 403

    rival = APIClient()
    rival.force_login(make_member(other_org, Role.OWNER))
    assert rival.get(URL).json() == []
    assert rival.get(f"{URL}{policy.pk}/").status_code == 404
    assert rival.patch(f"{URL}{policy.pk}/", {"name": "Mine"}, format="json").status_code == 404
    assert rival.delete(f"{URL}{policy.pk}/").status_code == 404
    policy.refresh_from_db()
    assert policy.name == "Course pages"
