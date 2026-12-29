from __future__ import annotations

from collections.abc import Callable

import pytest
from rest_framework.test import APIClient

from apps.accounts.models import Organization, User
from apps.core.roles import Role
from apps.developers import services
from apps.developers.models import ApiKey

pytestmark = pytest.mark.django_db
URL = "/api/app/developers/keys/"


def test_only_a_hash_of_the_secret_is_kept(owner_client: APIClient) -> None:
    created = owner_client.post(URL, {"name": "Server", "level": "otpCreator"}, format="json")
    secret = created.json()["secret"]
    key = ApiKey.unscoped.get()
    assert secret.startswith(f"vsk_{key.prefix}_")
    assert secret not in (key.key_hash, key.prefix)
    assert secret not in owner_client.get(URL).content.decode()


def test_uploaders_cannot_see_or_make_keys(
    org: Organization, make_member: Callable[..., User]
) -> None:
    client = APIClient()
    client.force_login(make_member(org, Role.UPLOADER))
    assert client.get(URL).status_code == 403
    assert client.post(URL, {"name": "x", "level": "viewer"}, format="json").status_code == 403


def test_keys_of_another_organization_are_hidden(
    owner_client: APIClient, other_org: Organization
) -> None:
    foreign = services.create_key(other_org, "Theirs", "otpCreator", None).key
    assert owner_client.get(URL).json() == []
    assert owner_client.delete(f"{URL}{foreign.pk}/").status_code == 404
    foreign.refresh_from_db()
    assert foreign.is_active


def test_active_key_limit(owner_client: APIClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(services, "MAX_ACTIVE_KEYS", 1)
    body = {"name": "Server", "level": "otpCreator"}
    assert owner_client.post(URL, body, format="json").status_code == 201
    refused = owner_client.post(URL, body, format="json")
    assert refused.status_code == 409
    assert refused.json()["code"] == "key_limit"
