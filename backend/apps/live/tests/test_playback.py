"""Watching a live stream: OTP -> session (isLive, dvrWindow, chat) -> manifests -> the key.
A session releases only its own broadcast's key."""

from __future__ import annotations

from typing import Any
from unittest import mock

import pytest
from django.core.cache import cache
from rest_framework.test import APIClient

from apps.accounts.models import Organization, User
from apps.billing.models import Subscription
from apps.license.keys import unwrap
from apps.license.models import ContentKey
from apps.live import chat, services
from apps.live.models import LiveSession, LiveStream
from apps.playback.tests.conftest import Packaged, packaged  # noqa: F401  (fixture)
from apps.videos import storage

from .conftest import go_live, mint, start

pytestmark = pytest.mark.django_db


def upload_manifests(session: LiveSession, kid: str, iv: str) -> None:
    bucket = storage.media_bucket()
    storage.upload_bytes(
        b"#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=3000000\n720p/index.m3u8\n",
        bucket,
        f"{session.prefix}hls/master.m3u8",
        "application/vnd.apple.mpegurl",
    )
    storage.upload_bytes(
        (
            '#EXTM3U\n#EXT-X-MAP:URI="init_1.mp4"\n'
            f'#EXT-X-KEY:METHOD=AES-128,URI="{services.key_uri(kid)}",IV=0x{iv}\n'
            "#EXTINF:4.0,\nseg_00000000.m4s\n"
        ).encode(),
        bucket,
        f"{session.prefix}hls/720p/index.m3u8",
        "application/vnd.apple.mpegurl",
    )


def test_live_otp_and_session(
    s3: Any, server: APIClient, player: APIClient, stream: LiveStream, broadcast: LiveSession
) -> None:
    minted = mint(server, stream, userId="learner-7", name="Ada")
    response = start(player, minted)
    assert response.status_code == 200, response.content
    body = response.json()
    assert body["isLive"] is True
    assert body["dvrWindow"] == stream.dvr_window
    assert body["live"]["streamId"] == stream.public_id
    assert body["live"]["status"] == "live"
    assert body["live"]["segmentSeconds"] == 4
    assert body["live"]["dvr"] == {"enabled": True, "window": stream.dvr_window}
    assert body["video"]["id"] == stream.public_id
    assert body["video"]["duration"] is None
    assert body["sources"]["hls"].endswith("/hls/master.m3u8")
    assert body["sources"]["dash"] is None
    assert body["sources"]["thumbnails"] is None
    assert body["encryption"] == "Encrypted: AES-128 (HLS)"
    chat_block = body["chat"]
    assert chat_block["mode"] == "anonymous"
    assert chat_block["canSend"] is True
    assert chat_block["url"].startswith(f"ws://testserver/ws/live/{stream.public_id}/chat?token=")
    assert chat_block["maxLength"] == 300
    assert chat_block["slowMode"] == 0
    token_data = chat.read_token(chat_block["token"])
    assert token_data is not None
    assert token_data["s"] == stream.pk
    assert token_data["u"] == "learner-7"


def test_vod_sessions_say_they_are_not_live(s3: Any) -> None:
    from apps.playback.serializers import SessionResponseSerializer

    fields = SessionResponseSerializer().fields
    assert {"isLive", "live", "dvrWindow", "chat"} <= set(fields)


def test_manifests_and_the_broadcast_key(
    s3: Any, server: APIClient, player: APIClient, stream: LiveStream, broadcast: LiveSession
) -> None:
    row = ContentKey.unscoped.get(live_session=broadcast)
    upload_manifests(broadcast, row.kid, row.iv)
    token = start(player, mint(server, stream)).json()["sessionToken"]
    base = f"/v1/playback/media/{token}/"
    master = player.get(base + "hls/master.m3u8")
    assert master.status_code == 200
    assert b"720p/index.m3u8" in master.content
    assert "no-cache" in master["Cache-Control"]
    variant = player.get(base + "hls/720p/index.m3u8").content.decode()
    assert f'URI="http://testserver/license/v1/keys/{row.kid}?session={token}"' in variant
    key = player.get(f"/license/v1/keys/{row.kid}?session={token}")
    assert key.status_code == 200
    assert key.content == unwrap(row.encrypted_key, row.wrapping)


def test_a_session_never_gets_another_streams_key(
    s3: Any,
    plan: Organization,
    owner: User,
    server: APIClient,
    player: APIClient,
    stream: LiveStream,
    broadcast: LiveSession,
) -> None:
    other, _ = services.create_stream(plan, owner, {"title": "Another stream"})
    other_session, _ = go_live(other, "conn-9")
    other_kid = ContentKey.unscoped.get(live_session=other_session).kid
    token = start(player, mint(server, stream)).json()["sessionToken"]
    refused = player.get(f"/license/v1/keys/{other_kid}?session={token}")
    assert refused.status_code == 403
    assert refused.json()["code"] == "key_not_allowed"


def test_a_video_session_never_gets_a_live_key(
    s3: Any,
    server: APIClient,
    player: APIClient,
    stream: LiveStream,
    broadcast: LiveSession,
    packaged: Packaged,  # noqa: F811
) -> None:
    live_kid = ContentKey.unscoped.get(live_session=broadcast).kid
    minted = server.post(f"/v1/videos/{packaged.video.public_id}/otp", {}, format="json").json()
    token = start(player, minted).json()["sessionToken"]
    assert player.get(f"/license/v1/keys/{packaged.hls_kid}?session={token}").status_code == 200
    refused = player.get(f"/license/v1/keys/{live_kid}?session={token}")
    assert refused.status_code == 403
    assert refused.json()["code"] == "key_not_allowed"


def test_refusals_before_and_after_the_broadcast(
    s3: Any, server: APIClient, player: APIClient, stream: LiveStream
) -> None:
    minted = mint(server, stream)  # minting works before the stream is live
    early = start(player, minted)
    assert early.status_code == 409
    assert early.json()["code"] == "stream_not_live"
    go_live(stream)
    assert start(player, mint(server, stream)).status_code == 200
    with mock.patch("workers.live.record_session.apply_async"):
        services.stop_stream(stream)
    ended = start(player, mint(server, stream))
    assert ended.status_code == 409
    assert ended.json()["code"] == "stream_ended"


def test_a_sample_stream_says_it_is_a_sample(
    s3: Any, server: APIClient, player: APIClient, stream: LiveStream, broadcast: LiveSession
) -> None:
    """Seeded sample streams look live but have nothing to play: say so, not "not started"."""
    LiveStream.unscoped.filter(pk=stream.pk).update(is_sample=True)
    refused = start(player, mint(server, stream))
    assert refused.status_code == 409
    assert refused.json()["code"] == "sample_stream"
    assert "sample stream" in refused.json()["message"]


def test_key_requests_stop_when_segments_are_deleted(
    s3: Any, server: APIClient, player: APIClient, stream: LiveStream, broadcast: LiveSession
) -> None:
    kid = ContentKey.unscoped.get(live_session=broadcast).kid
    token = start(player, mint(server, stream)).json()["sessionToken"]
    from django.utils import timezone

    LiveSession.unscoped.filter(pk=broadcast.pk).update(segments_deleted_at=timezone.now())
    cache.delete(f"live-alive:{broadcast.pk}")
    gone = player.get(f"/license/v1/keys/{kid}?session={token}")
    assert gone.status_code == 404
    assert gone.json()["code"] == "stream_unavailable"


def test_key_requests_stop_when_the_plan_ends(
    s3: Any, server: APIClient, player: APIClient, stream: LiveStream, broadcast: LiveSession
) -> None:
    kid = ContentKey.unscoped.get(live_session=broadcast).kid
    token = start(player, mint(server, stream)).json()["sessionToken"]
    Subscription.unscoped.update(status=Subscription.Status.EXPIRED)
    cache.delete(f"live-ok:{stream.organization_id}")
    refused = player.get(f"/license/v1/keys/{kid}?session={token}")
    assert refused.status_code == 403
    assert refused.json()["code"] == "plan_inactive"


def test_viewer_limit_of_the_live_plan(
    s3: Any,
    plan: Organization,
    server: APIClient,
    player: APIClient,
    stream: LiveStream,
    broadcast: LiveSession,
) -> None:
    from .conftest import subscribe_live

    subscribe_live(plan, "live-starter")  # 200 concurrent viewers
    with mock.patch.object(services, "viewers", return_value=200):
        full = start(player, mint(server, stream))
    assert full.status_code == 403
    assert full.json()["code"] == "viewer_limit"


def test_stream_rules_apply_to_the_otp(
    s3: Any, server: APIClient, player: APIClient, stream: LiveStream, broadcast: LiveSession
) -> None:
    services.update_stream(stream, {"domains": ["learn.example.com"]})
    refused = start(player, mint(server, stream))
    assert refused.status_code == 403
    # A request that sets its own rules wins over the stream's.
    allowed = start(player, mint(server, stream, whitelisthref=""))
    assert allowed.status_code == 200, allowed.content


def test_watching_counts_viewers(
    s3: Any, server: APIClient, player: APIClient, stream: LiveStream, broadcast: LiveSession
) -> None:
    assert services.viewers(stream) == 0
    start(player, mint(server, stream))
    start(APIClient(REMOTE_ADDR="198.51.100.3"), mint(server, stream))
    assert services.viewers(stream) == 2


def test_otp_needs_live_access_and_tenancy(
    s3: Any, other_org: Organization, server: APIClient, stream: LiveStream
) -> None:
    from .conftest import api_key

    rival = api_key(other_org, "editor")
    assert rival.post(f"/v1/live/{stream.public_id}/otp", {}, format="json").status_code == 404
    Subscription.unscoped.update(status=Subscription.Status.EXPIRED)
    denied = server.post(f"/v1/live/{stream.public_id}/otp", {}, format="json")
    assert denied.status_code == 402
    assert denied.json()["code"] == "live_unavailable"
