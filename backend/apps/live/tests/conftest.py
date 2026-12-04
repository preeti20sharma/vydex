"""Fixtures for live streaming: plans, a stream with its key, a broadcast in progress, hook
clients, and the playback clients the player uses."""

from __future__ import annotations

from collections.abc import Callable, Iterator
from datetime import timedelta
from typing import Any

import pytest
from django.core.cache import cache
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import Organization, User
from apps.billing.models import Subscription
from apps.developers.models import ApiKeyLevel
from apps.developers.services import create_key
from apps.live import services
from apps.live.models import LiveSession, LiveStream
from apps.videos.tests.conftest import fake_tools, plan, s3  # noqa: F401  (fixtures)

HOOK_SECRET = "test-live-hook-secret-0123456789abcdef"
SOURCE = {
    "width": 1920,
    "height": 1080,
    "fps": 30.0,
    "videoCodec": "h264",
    "audioCodec": "aac",
    "hasAudio": True,
    "keyframeInterval": 2.0,
}


@pytest.fixture(autouse=True)
def _fresh_cache() -> Iterator[None]:
    cache.clear()
    yield
    cache.clear()


@pytest.fixture(autouse=True)
def _hook_secret() -> Iterator[None]:
    with override_settings(LIVE_HOOK_SECRET=HOOK_SECRET):
        yield


@pytest.fixture(autouse=True)
def _no_mediamtx(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    """Kicks go nowhere; tests read the list to see which paths were kicked."""
    kicked: list[str] = []

    def kick(name: str) -> bool:
        kicked.append(name)
        return True

    monkeypatch.setattr("apps.live.mediamtx.kick_path", kick)
    return kicked


@pytest.fixture
def kicked(_no_mediamtx: list[str]) -> list[str]:
    return _no_mediamtx


def subscribe_live(org: Organization, plan_id: str = "live-growth") -> Subscription:
    now = timezone.now()
    sub = Subscription.unscoped.create(
        organization=org,
        kind=Subscription.Kind.LIVE,
        plan_id=plan_id,
        status=Subscription.Status.ACTIVE,
        starts_at=now - timedelta(days=1),
        expires_at=now + timedelta(days=30),
        bandwidth_gb=500,
        storage_gb=50,
        seats=2,
    )
    cache.delete(f"live-ok:{org.pk}")
    return sub


@pytest.fixture
def live_plan(org: Organization) -> Organization:
    """A Live Growth subscription (every live feature) and no video plan."""
    subscribe_live(org)
    return org


@pytest.fixture
def made(plan: Organization, owner: User) -> tuple[LiveStream, str]:  # noqa: F811
    """A stream (on the trial, which includes live) and its stream key."""
    return services.create_stream(plan, owner, {"title": "Weekly class", "dvr_enabled": True})


@pytest.fixture
def stream(made: tuple[LiveStream, str]) -> LiveStream:
    return made[0]


@pytest.fixture
def stream_key(made: tuple[LiveStream, str]) -> str:
    return made[1]


def go_live(
    stream: LiveStream, source_id: str = "conn-1", source: dict[str, Any] | None = None
) -> tuple[LiveSession, dict[str, Any]]:
    job = services.on_ready(stream.path, source_id, "rtmpConn", source or SOURCE)
    stream.refresh_from_db()
    return LiveSession.unscoped.get(pk=job["session"]), job


@pytest.fixture
def broadcast(stream: LiveStream) -> LiveSession:
    return go_live(stream)[0]


@pytest.fixture
def hook() -> Callable[[str, dict[str, Any]], Any]:
    """POST to an internal hook with the secret, as MediaMTX and the transcoder do."""
    client = APIClient()

    def call(name: str, body: dict[str, Any], secret: str = HOOK_SECRET) -> Any:
        return client.post(
            f"/internal/live/{name}", body, format="json", HTTP_X_LIVE_HOOK_SECRET=secret
        )

    return call


def api_key(org: Organization, level: str, user: User | None = None) -> APIClient:
    client = APIClient()
    secret = create_key(org, f"{level} key", level, user).secret
    client.credentials(HTTP_AUTHORIZATION=f"Apisecret {secret}")
    return client


@pytest.fixture
def editor(plan: Organization, owner: User) -> APIClient:  # noqa: F811
    return api_key(plan, ApiKeyLevel.EDITOR, owner)


@pytest.fixture
def server(plan: Organization, owner: User) -> APIClient:  # noqa: F811
    return api_key(plan, ApiKeyLevel.OTP_CREATOR, owner)


@pytest.fixture
def player() -> APIClient:
    return APIClient(HTTP_USER_AGENT="Mozilla/5.0 Player test", REMOTE_ADDR="203.0.113.7")


def mint(server: APIClient, stream: LiveStream, **body: Any) -> dict[str, str]:
    response = server.post(f"/v1/live/{stream.public_id}/otp", body, format="json")
    assert response.status_code == 200, response.content
    return dict(response.json())


def start(player: APIClient, minted: dict[str, str]) -> Any:
    body = {"otp": minted["otp"], "playbackInfo": minted["playbackInfo"]}
    return player.post("/v1/playback/session", body, format="json")
