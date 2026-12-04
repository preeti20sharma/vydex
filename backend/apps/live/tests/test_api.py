"""The dashboard API (/api/app/live/) and the public API (/v1/live): CRUD, keys, start/stop,
health, moderation, polls, plan gating, roles and tenancy."""

from __future__ import annotations

from collections.abc import Callable
from datetime import timedelta
from typing import Any
from unittest import mock

import pytest
from django.core.cache import cache
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import Organization, User
from apps.billing.models import Subscription
from apps.core.models import AuditLog
from apps.core.roles import Role
from apps.live import encoding, services
from apps.live.models import ChatMessage, LiveSession, LiveStatus, LiveStream

from .conftest import api_key, go_live

pytestmark = pytest.mark.django_db
APP = "/api/app/live/"


@pytest.fixture
def client(plan: Organization, owner_client: APIClient) -> APIClient:
    return owner_client


def as_member(org: Organization, role: str, make_member: Callable[..., User]) -> APIClient:
    client = APIClient()
    user = make_member(org, role)
    client.force_authenticate(user)
    client.force_login(user)
    return client


# ----------------------------------------------------------------------------- dashboard


def test_create_shows_the_key_once(client: APIClient) -> None:
    response = client.post(
        f"{APP}streams/", {"title": "Morning class", "chat_mode": "authenticated"}, format="json"
    )
    assert response.status_code == 201, response.content
    body = response.json()
    key = body["stream_key"]
    assert key.startswith("lsk_")
    assert body["ingest"]["rtmp"]["stream_key"].endswith(f"?key={key}")
    assert key in body["ingest"]["srt"]["url"]
    stream = body["stream"]
    assert stream["status"] == "idle"
    assert stream["chat_mode"] == "authenticated"
    assert stream["record"] is True  # the trial includes recording, on by default
    assert stream["stream_key_masked"] == f"lsk_****{key[-4:]}"
    detail = client.get(f"{APP}streams/{stream['id']}/").json()
    assert key not in str(detail)
    row = LiveStream.unscoped.get(public_id=stream["id"])
    assert row.key_hash == encoding.key_hash(key)
    assert AuditLog.unscoped.filter(action="live.created").exists()


def test_tabs_list_active_scheduled_and_past(
    client: APIClient, plan: Organization, owner: User
) -> None:
    idle, _ = services.create_stream(plan, owner, {"title": "Idle stream"})
    live, _ = services.create_stream(plan, owner, {"title": "Live stream"})
    go_live(live)
    later, _ = services.create_stream(
        plan, owner, {"title": "Later stream", "scheduled_at": timezone.now() + timedelta(days=2)}
    )
    done, _ = services.create_stream(plan, owner, {"title": "Done stream"})
    with mock.patch("workers.live.record_session.apply_async"):
        services.stop_stream(done)

    def ids(tab: str) -> list[str]:
        return [s["id"] for s in client.get(f"{APP}streams/?tab={tab}").json()]

    assert ids("active") == [live.public_id, idle.public_id]
    assert ids("scheduled") == [later.public_id]
    assert ids("past") == [done.public_id]
    live_row = client.get(f"{APP}streams/?tab=active").json()[0]
    assert live_row["current_session"]["status"] == "active"


def test_update_validates_and_gates(client: APIClient, stream: LiveStream) -> None:
    url = f"{APP}streams/{stream.public_id}/"
    ok = client.patch(url, {"dvr_window": 3600, "slow_mode_seconds": 10}, format="json")
    assert ok.status_code == 200
    assert ok.json()["dvr_window"] == 3600
    assert client.patch(url, {"dvr_window": 10}, format="json").status_code == 400
    soon = (timezone.now() + timedelta(hours=1)).isoformat()
    assert client.patch(url, {"scheduled_at": soon}, format="json").json()["status"] == "scheduled"
    assert client.patch(url, {"scheduled_at": None}, format="json").json()["status"] == "idle"
    past = (timezone.now() - timedelta(hours=1)).isoformat()
    assert client.patch(url, {"scheduled_at": past}, format="json").json()["code"] == (
        "invalid_schedule"
    )


def test_live_starter_cannot_use_low_latency_or_polls(
    owner_client: APIClient, live_plan: Organization, owner: User
) -> None:
    Subscription.unscoped.filter(organization=live_plan).update(plan_id="live-starter")
    cache.clear()
    access = owner_client.get(f"{APP}access/").json()
    assert access["allowed"] is True
    assert access["plan_id"] == "live-starter"
    assert access["features"]["latency"] is False
    assert access["features"]["chat"] is True
    assert access["concurrent_viewers"] == 200
    low = owner_client.post(
        f"{APP}streams/", {"title": "Fast stream", "latency_mode": "low"}, format="json"
    )
    assert low.status_code == 402
    assert low.json()["code"] == "plan_feature_unavailable"
    made = owner_client.post(f"{APP}streams/", {"title": "Normal stream"}, format="json").json()
    poll = owner_client.post(
        f"{APP}streams/{made['stream']['id']}/polls/",
        {"question": "Ready?", "options": ["Yes", "No"]},
        format="json",
    )
    assert poll.status_code == 402


def test_no_live_plan_means_402(owner_client: APIClient, org: Organization) -> None:
    access = owner_client.get(f"{APP}access/").json()
    assert access["allowed"] is False
    assert access["required_plan"]["id"] == "live-starter"
    refused = owner_client.post(f"{APP}streams/", {"title": "No plan"}, format="json")
    assert refused.status_code == 402
    assert refused.json()["code"] == "live_unavailable"


def test_live_plan_without_a_video_plan_is_enough(
    owner_client: APIClient, live_plan: Organization
) -> None:
    response = owner_client.post(f"{APP}streams/", {"title": "Live only"}, format="json")
    assert response.status_code == 201


def test_rotate_key(client: APIClient, stream: LiveStream, stream_key: str) -> None:
    response = client.post(f"{APP}streams/{stream.public_id}/rotate-key/")
    assert response.status_code == 200
    new_key = response.json()["stream_key"]
    assert new_key != stream_key
    stream.refresh_from_db()
    assert stream.key_hash == encoding.key_hash(new_key)
    assert stream.key_rotated_at is not None
    assert services.authorize(
        {"action": "publish", "path": stream.path, "query": f"key={stream_key}"}
    ) == (False, "bad_key")


def test_start_stop_and_delete(client: APIClient, stream: LiveStream, kicked: list[str]) -> None:
    url = f"{APP}streams/{stream.public_id}/"
    go_live(stream)
    assert client.delete(url).status_code == 409
    with mock.patch("workers.live.record_session.apply_async"):
        stopped = client.post(url + "stop/")
    assert stopped.json()["status"] == "ended"
    assert kicked == [stream.path]
    assert stopped.json()["last_session"]["end_reason"] == "stopped"
    assert client.post(url + "start/").json()["status"] == "idle"
    with mock.patch("workers.live.delete_live_prefix.delay") as cleanup:
        response = client.delete(url)
    assert response.status_code == 204
    assert not LiveStream.unscoped.filter(pk=stream.pk).exists()
    assert cleanup.call_count == 0  # queued on commit (tests run inside one transaction)


def test_health_sessions_and_preview(
    client: APIClient, stream: LiveStream, broadcast: LiveSession
) -> None:
    services.record_health(
        broadcast,
        {"at": "2026-01-01T00:00:00Z", "bitrate_kbps": 4500, "fps": 30, "keyframe_interval": 2,
         "readers": 1, "viewers": 3, "speed": 1.0, "issues": [], "status": "good"},
    )  # fmt: skip
    health = client.get(f"{APP}streams/{stream.public_id}/health/").json()
    assert health["status"] == "live"
    assert health["peak_viewers"] == 3
    assert health["samples"][-1]["bitrate_kbps"] == 4500
    sessions = client.get(f"{APP}streams/{stream.public_id}/sessions/").json()
    assert [s["id"] for s in sessions] == [broadcast.pk]
    preview = client.post(f"{APP}streams/{stream.public_id}/preview-otp/").json()
    assert preview["otp"]
    assert preview["playback_info"]
    assert preview["player_url"]
    LiveStream.unscoped.filter(pk=stream.pk).update(is_sample=True)
    sample = client.post(f"{APP}streams/{stream.public_id}/preview-otp/")
    assert sample.status_code == 409
    assert sample.json()["code"] == "sample_stream"


def test_roles_read_vs_manage(
    stream: LiveStream, plan: Organization, make_member: Callable[..., User]
) -> None:
    analyst = as_member(plan, Role.ANALYST, make_member)
    assert analyst.get(f"{APP}streams/").status_code == 200
    assert analyst.get(f"{APP}streams/{stream.public_id}/chat/").status_code == 200
    assert analyst.post(f"{APP}streams/", {"title": "Nope nope"}, format="json").status_code == 403
    assert analyst.post(f"{APP}streams/{stream.public_id}/stop/").status_code == 403
    uploader = as_member(plan, Role.UPLOADER, make_member)
    assert uploader.post(f"{APP}streams/{stream.public_id}/rotate-key/").status_code == 200


def test_other_organizations_see_nothing(
    stream: LiveStream, other_org: Organization, make_member: Callable[..., User]
) -> None:
    rival = as_member(other_org, Role.OWNER, make_member)
    assert rival.get(f"{APP}streams/{stream.public_id}/").status_code == 404
    assert rival.get(f"{APP}streams/").json() == []
    assert rival.post(f"{APP}streams/{stream.public_id}/stop/").status_code in (402, 404)


# ----------------------------------------------------------------------------- moderation API


def test_chat_moderation_endpoints(client: APIClient, stream: LiveStream) -> None:
    base = f"{APP}streams/{stream.public_id}/"
    sent = client.post(base + "chat/", {"text": "Welcome everyone"}, format="json")
    assert sent.status_code == 201
    assert sent.json()["author"]["role"] == "moderator"
    for n in range(3):
        ChatMessage.unscoped.create(
            organization_id=stream.organization_id, stream=stream, author_key="ab" * 8,
            author_user_id="u-9", author_name="Viewer", text=f"v{n}",
        )  # fmt: skip
    page = client.get(base + "chat/").json()
    assert [m["text"] for m in page["results"]] == ["Welcome everyone", "v0", "v1", "v2"]
    assert page["has_more"] is False
    assert page["results"][1]["author"]["user_id"] == "u-9"
    oldest = page["results"][1]["id"]
    assert [m["text"] for m in client.get(base + f"chat/?before={oldest}").json()["results"]] == [
        "Welcome everyone"
    ]
    assert client.delete(base + f"chat/{oldest}/").status_code == 204
    assert client.delete(base + f"chat/{oldest}/").status_code == 404
    assert len(client.get(base + "chat/").json()["results"]) == 3
    assert len(client.get(base + "chat/?include_deleted=1").json()["results"]) == 4

    muted = client.post(base + "mutes/", {"author_id": "ab" * 8, "minutes": 5}, format="json")
    assert muted.status_code == 201
    assert muted.json()["author_name"] == "Viewer"
    assert [m["author_id"] for m in client.get(base + "mutes/").json()] == ["ab" * 8]
    assert client.post(base + "mutes/", {"author_id": "zz"}, format="json").status_code == 400
    assert client.delete(base + f"mutes/{'ab' * 8}/").status_code == 204
    assert client.delete(base + f"mutes/{'ab' * 8}/").status_code == 404

    assert client.put(base + "slow-mode/", {"seconds": 15}, format="json").json() == {"seconds": 15}
    assert client.put(base + "slow-mode/", {"seconds": 999}, format="json").status_code == 400
    assert client.post(base + "chat/clear/").json() == {"count": 3}


def test_polls_crud_and_lifecycle(client: APIClient, stream: LiveStream) -> None:
    base = f"{APP}streams/{stream.public_id}/polls/"
    created = client.post(
        base,
        {"kind": "quiz", "question": "Capital of France?", "options": ["Rome", "Paris"],
         "correct_option": 1},
        format="json",
    )  # fmt: skip
    assert created.status_code == 201, created.content
    poll = created.json()
    assert poll["status"] == "draft"
    assert poll["results"] == {"counts": [0, 0], "total": 0}
    url = f"{base}{poll['id']}/"
    edited = client.patch(url, {"question": "Capital of France, again?"}, format="json")
    assert edited.status_code == 200
    assert edited.json()["question"].endswith("again?")
    assert client.post(url + "reveal/").json()["code"] == "poll_not_closed"
    assert client.post(url + "open/").json()["status"] == "open"
    assert client.patch(url, {"question": "Too late now"}, format="json").json()["code"] == (
        "poll_not_draft"
    )
    assert client.post(url + "close/").json()["status"] == "closed"
    assert client.post(url + "reveal/").json()["revealed"] is True
    assert [p["id"] for p in client.get(base).json()] == [poll["id"]]
    assert client.delete(url).status_code == 204
    assert client.get(url).status_code == 404


# ----------------------------------------------------------------------------- public API


def test_public_create_get_start_stop_delete(
    editor: APIClient, stream: LiveStream, kicked: list[str]
) -> None:
    created = editor.post(
        "/v1/live",
        {"title": "Public stream", "dvr": True, "dvrWindow": 600, "chatMode": "off",
         "whitelisthref": "learn.example.com"},
        format="json",
    )  # fmt: skip
    assert created.status_code == 201, created.content
    body = created.json()
    key = body["streamKey"]
    assert body["ingest"]["rtmp"]["streamKey"].endswith(f"?key={key}")
    assert body["dvr"] == {"enabled": True, "windowSeconds": 600}
    assert body["chatMode"] == "off"
    assert body["whitelisthref"] == ["learn.example.com"]
    assert body["status"] == "idle"
    assert body["session"] is None
    stream_id = body["id"]

    fetched = editor.get(f"/v1/live/{stream_id}").json()
    assert "streamKey" not in fetched
    assert key not in str(fetched)
    assert fetched["ingest"]["rtmp"]["streamKey"].endswith("?key=lsk_****" + key[-4:])

    row = LiveStream.unscoped.get(public_id=stream_id)
    go_live(row)
    live = editor.get(f"/v1/live/{stream_id}").json()
    assert live["status"] == "live"
    assert live["session"]["status"] == "active"
    assert editor.delete(f"/v1/live/{stream_id}").status_code == 409
    with mock.patch("workers.live.record_session.apply_async"):
        stopped = editor.post(f"/v1/live/{stream_id}/stop")
    assert stopped.status_code == 200
    assert stopped.json()["status"] == "ended"
    assert kicked == [row.path]
    assert stopped.json()["session"]["endReason"] == "stopped"
    assert stopped.json()["recordings"][0]["recording"]["status"] == "pending"
    assert editor.post(f"/v1/live/{stream_id}/start").json()["status"] == "idle"
    assert editor.delete(f"/v1/live/{stream_id}").status_code == 204
    assert editor.get(f"/v1/live/{stream_id}").status_code == 404


def test_public_key_levels_and_tenancy(
    plan: Organization, owner: User, other_org: Organization, stream: LiveStream
) -> None:
    viewer = api_key(plan, "viewer", owner)
    assert viewer.get(f"/v1/live/{stream.public_id}").status_code == 200
    assert viewer.post("/v1/live", {"title": "Nope nope"}, format="json").status_code == 403
    assert viewer.post(f"/v1/live/{stream.public_id}/stop").status_code == 403
    otp_only = api_key(plan, "otpCreator", owner)
    assert otp_only.delete(f"/v1/live/{stream.public_id}").status_code == 403
    rival = api_key(other_org, "editor")
    assert rival.get(f"/v1/live/{stream.public_id}").status_code == 404
    assert rival.post(f"/v1/live/{stream.public_id}/stop").status_code == 404
    assert rival.delete(f"/v1/live/{stream.public_id}").status_code == 404
    assert LiveStream.unscoped.filter(pk=stream.pk, status=LiveStatus.IDLE).exists()


def test_public_validation(editor: APIClient) -> None:
    bad = editor.post("/v1/live", {"title": "abc"}, format="json")
    assert bad.status_code == 400
    assert bad.json()["code"] == "invalid"
    window = editor.post("/v1/live", {"title": "Window", "dvrWindow": 5}, format="json")
    assert window.status_code == 400


def test_public_create_is_idempotent(editor: APIClient) -> None:
    first = editor.post(
        "/v1/live", {"title": "Once only"}, format="json", HTTP_IDEMPOTENCY_KEY="abc-123"
    )
    second = editor.post(
        "/v1/live", {"title": "Once only"}, format="json", HTTP_IDEMPOTENCY_KEY="abc-123"
    )
    assert first.status_code == 201
    assert second.json()["id"] == first.json()["id"]
    assert LiveStream.unscoped.filter(title="Once only").count() == 1


def test_openapi_lists_the_live_endpoints() -> None:
    schema = APIClient().get("/v1/openapi.json").json()
    for path in ("/v1/live", "/v1/live/{stream_id}", "/v1/live/{stream_id}/otp",
                 "/v1/live/{stream_id}/start", "/v1/live/{stream_id}/stop"):  # fmt: skip
        assert path in schema["paths"], path
    assert any(tag["name"] == "Live" for tag in schema["tags"])


def test_sample_stream_hides_nothing_secret(client: APIClient, stream: LiveStream) -> None:
    detail: dict[str, Any] = client.get(f"{APP}streams/{stream.public_id}/").json()
    assert "key_hash" not in detail
    assert "key_hint" not in detail
