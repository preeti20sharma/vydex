"""Fixtures and helpers for the analytics, piracy and security tests.

The packaged video, the OTP-minting ``server`` client and the ``player`` client come from the
playback tests; ``plan`` (a trial, which includes every gated feature) and ``s3`` from the video
tests.
"""

from __future__ import annotations

from collections.abc import Iterator
from datetime import UTC, datetime
from typing import Any

import pytest
from django.core.cache import cache
from rest_framework.test import APIClient

from apps.analytics import buffer
from apps.analytics.store import PlaybackRow, SecurityRow
from apps.playback.tests.conftest import (  # fixtures
    Packaged,  # noqa: F401
    api_secret,  # noqa: F401
    packaged,  # noqa: F401
    player,  # noqa: F401
    server,  # noqa: F401
)
from apps.videos.models import Video
from apps.videos.tests.conftest import plan, s3  # noqa: F401

APP = "/api/app/"


@pytest.fixture(autouse=True)
def _fresh_state() -> Iterator[None]:
    cache.clear()
    buffer.clear()
    yield
    cache.clear()
    buffer.clear()


def mint(server: APIClient, video: Video, **body: Any) -> dict[str, str]:  # noqa: F811
    response = server.post(f"/v1/videos/{video.public_id}/otp", body, format="json")
    assert response.status_code == 200, response.content
    return dict(response.json())


def start(player: APIClient, minted: dict[str, str], **extra: Any) -> Any:  # noqa: F811
    body = {"otp": minted["otp"], "playbackInfo": minted["playbackInfo"], **extra}
    return player.post("/v1/playback/session", body, format="json")


def play(server: APIClient, player: APIClient, video: Video, **otp: Any) -> str:  # noqa: F811
    """Mint an OTP and start a session; returns the session token."""
    response = start(player, mint(server, video, **otp))
    assert response.status_code == 200, response.content
    return str(response.json()["sessionToken"])


def device(n: int, **extra: Any) -> APIClient:
    """A player on its own device: its own user agent and network."""
    return APIClient(
        HTTP_USER_AGENT=f"Mozilla/5.0 Device {n}", REMOTE_ADDR=f"198.51.100.{n}", **extra
    )


def beat(client: APIClient, token: str, **body: Any) -> Any:
    data = {"sessionToken": token, "event": "heartbeat", "position": 0, **body}
    return client.post("/v1/playback/heartbeat", data, format="json")


def ts(day: int, hour: int = 12, minute: int = 0) -> datetime:
    return datetime(2026, 11, day, hour, minute, tzinfo=UTC)


def prow(org_id: Any, **values: Any) -> PlaybackRow:
    values.setdefault("video_id", "video-1")
    values.setdefault("session_id", "s-1")
    values.setdefault("event", "heartbeat")
    values.setdefault("ts", ts(1))
    return PlaybackRow(org_id=str(org_id), **values)


def srow(org_id: Any, reason: str, **values: Any) -> SecurityRow:
    values.setdefault("ts", ts(1))
    values.setdefault("blocked", True)
    return SecurityRow(org_id=str(org_id), reason=reason, **values)
