"""Fixtures for the public API and webhooks: keys at each level, a rival org's key, fake DNS."""

from __future__ import annotations

from collections.abc import Callable, Iterator

import pytest
from django.core.cache import cache
from rest_framework.test import APIClient

from apps.accounts.models import Organization, User
from apps.developers import webhooks
from apps.developers.services import create_key
from apps.videos.tests.conftest import fake_tools, plan, s3  # noqa: F401  (fixtures)

# Hosts the fake resolver knows. Anything else resolves to a public documentation address.
PRIVATE_HOSTS = {
    "localhost": "127.0.0.1",
    "internal.example.com": "10.0.0.5",
    "metadata.example.com": "169.254.169.254",
    "loopback.example.com": "127.0.0.1",
}
PUBLIC_IP = "93.184.215.14"


@pytest.fixture(autouse=True)
def _fresh_cache() -> Iterator[None]:
    cache.clear()
    yield
    cache.clear()


@pytest.fixture(autouse=True)
def fake_dns(monkeypatch: pytest.MonkeyPatch) -> dict[str, str]:
    """Webhook URL checks resolve hosts without the network. Tests may edit the returned map."""
    hosts = dict(PRIVATE_HOSTS)

    def resolve(host: str, port: int) -> list[str]:
        if host.replace(".", "").isdigit() or ":" in host:
            return [host]
        return [hosts.get(host, PUBLIC_IP)]

    monkeypatch.setattr(webhooks, "_resolve", resolve)
    return hosts


def key_client(org: Organization, level: str, user: User | None = None) -> APIClient:
    client = APIClient()
    secret = create_key(org, f"{level} key", level, user).secret
    client.credentials(HTTP_AUTHORIZATION=f"Apisecret {secret}")
    return client


@pytest.fixture
def keys(org: Organization, owner: User) -> Callable[[str], APIClient]:
    """``keys("editor")``: a client with a key of that level on the main org."""
    return lambda level: key_client(org, level, owner)


@pytest.fixture
def rival(other_org: Organization) -> APIClient:
    """An editor key of another organization: everything of ``org`` must look absent (404)."""
    return key_client(other_org, "editor")


@pytest.fixture
def editor(keys: Callable[[str], APIClient]) -> APIClient:
    return keys("editor")


@pytest.fixture
def viewer(keys: Callable[[str], APIClient]) -> APIClient:
    return keys("viewer")


@pytest.fixture
def uploader(keys: Callable[[str], APIClient]) -> APIClient:
    return keys("uploader")


@pytest.fixture
def capture_deliveries(monkeypatch: pytest.MonkeyPatch) -> list[int]:
    """Record delivery ids queued for sending instead of making HTTP calls."""
    queued: list[int] = []
    monkeypatch.setattr("workers.webhooks.deliver.delay", lambda pk: queued.append(pk))
    return queued
