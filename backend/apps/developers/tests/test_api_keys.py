"""API keys: created once, stored hashed, scoped to one organization, revocable."""

from __future__ import annotations

from collections.abc import Callable

import pytest
from rest_framework.test import APIClient

from apps.accounts.models import Organization, User
from apps.core.models import AuditLog
from apps.core.roles import Role
from apps.developers.models import ApiKey, level_allows
from apps.developers.services import find_key

pytestmark = pytest.mark.django_db
URL = "/api/app/developers/keys/"


def test_create_list_and_revoke(owner_client: APIClient, org: Organization) -> None:
    response = owner_client.post(URL, {"name": "Backend", "level": "otpCreator"}, format="json")
    assert response.status_code == 201, response.content
    secret = response.json()["secret"]
    assert secret.startswith("vsk_")
    key = ApiKey.unscoped.get()
    assert secret not in key.key_hash
    assert key.prefix in secret
    listed = owner_client.get(URL).json()
    assert listed[0]["name"] == "Backend"
    assert "secret" not in listed[0]
    assert find_key(secret) == key

    assert owner_client.delete(f"{URL}{key.pk}/").status_code == 204
    assert find_key(secret) is None
    actions = set(AuditLog.unscoped.values_list("action", flat=True))
    assert {"api_key.created", "api_key.revoked"} <= actions


def test_find_key_rejects_lookalikes(owner_client: APIClient) -> None:
    secret = owner_client.post(URL, {"name": "k", "level": "viewer"}, format="json").json()[
        "secret"
    ]
    assert find_key(secret[:-1] + ("A" if secret[-1] != "A" else "B")) is None
    assert find_key("vsk_short") is None
    assert find_key("") is None


def test_levels_are_ordered() -> None:
    assert level_allows("editor", "otpCreator")
    assert level_allows("otpCreator", "otpCreator")
    assert not level_allows("viewer", "otpCreator")


def test_only_developer_managers_see_keys(
    api_client: APIClient, org: Organization, make_member: Callable[..., User]
) -> None:
    api_client.force_login(make_member(org, Role.UPLOADER))
    assert api_client.get(URL).status_code == 403


def test_keys_are_tenant_scoped(
    owner_client: APIClient,
    api_client: APIClient,
    other_org: Organization,
    make_member: Callable[..., User],
) -> None:
    owner_client.post(URL, {"name": "Mine", "level": "viewer"}, format="json")
    key = ApiKey.unscoped.get()
    rival = APIClient()
    rival.force_login(make_member(other_org, Role.OWNER))
    assert rival.get(URL).json() == []
    assert rival.delete(f"{URL}{key.pk}/").status_code == 404
