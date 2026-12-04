"""The chat WebSockets with WebsocketCommunicator: modes, history, moderation (delete, mute, slow
mode, clear), rate limits, polls and quizzes."""

from __future__ import annotations

import asyncio
from typing import Any

import pytest
from channels.db import database_sync_to_async
from channels.routing import URLRouter
from channels.testing import WebsocketCommunicator

from apps.accounts.models import Organization, User
from apps.core.roles import Role
from apps.live import chat, gating
from apps.live.consumers import CLOSE_FORBIDDEN, CLOSE_NOT_FOUND, CLOSE_UNAUTHENTICATED
from apps.live.models import ChatMessage, ChatMode, LiveStream, Poll
from config.routing import websocket_urlpatterns

pytestmark = pytest.mark.django_db(transaction=True)
PLAYER_ORIGIN = (b"origin", b"http://player.testserver")
APP_ORIGIN = (b"origin", b"http://testserver")


def application() -> Any:
    return URLRouter(websocket_urlpatterns)


def viewer_token(stream: LiveStream, user_id: str = "", name: str = "", dev: str = "dev-1") -> str:
    access = gating.access(stream.organization)
    block = chat.session_chat(
        stream, {"userId": user_id, "name": name}, {"dev": dev, "sid": dev}, access
    )
    assert block["token"]
    return str(block["token"])


async def connect_viewer(
    stream: LiveStream, token: str, origin: tuple[bytes, bytes] = PLAYER_ORIGIN
) -> tuple[WebsocketCommunicator, dict[str, Any]]:
    comm = WebsocketCommunicator(
        application(), f"/ws/live/{stream.public_id}/chat?token={token}", headers=[origin]
    )
    connected, code = await comm.connect()
    assert connected, code
    hello = await comm.receive_json_from()
    assert hello["type"] == "hello"
    return comm, hello


async def connect_mod(
    stream: LiveStream, user: Any
) -> tuple[WebsocketCommunicator, dict[str, Any]]:
    comm = WebsocketCommunicator(
        application(), f"/ws/live/{stream.public_id}/moderate/", headers=[APP_ORIGIN]
    )
    comm.scope["user"] = user
    connected, code = await comm.connect()
    assert connected, code
    hello = await comm.receive_json_from()
    return comm, hello


async def until(comm: WebsocketCommunicator, kind: str, timeout: float = 2) -> dict[str, Any]:
    """The next event of ``kind`` (skipping others)."""
    while True:
        event = await comm.receive_json_from(timeout=timeout)
        if event.get("type") == kind:
            return dict(event)


async def poll_where(comm: WebsocketCommunicator, check: Any, timeout: float = 3) -> dict[str, Any]:
    """The next ``poll`` event whose poll passes ``check`` (earlier pushes are skipped)."""
    while True:
        poll = (await until(comm, "poll", timeout))["poll"]
        if check(poll):
            return dict(poll)


async def ask(comm: WebsocketCommunicator, payload: dict[str, Any], kind: str) -> dict[str, Any]:
    await comm.send_json_to(payload)
    return await until(comm, kind)


async def set_mode(stream: LiveStream, mode: str, slow: int = 0) -> None:
    await database_sync_to_async(LiveStream.unscoped.filter(pk=stream.pk).update)(
        chat_mode=mode, slow_mode_seconds=slow
    )
    stream.chat_mode, stream.slow_mode_seconds = mode, slow


# ----------------------------------------------------------------------------- connecting


async def test_bad_tokens_unknown_streams_and_foreign_origins_are_refused(
    stream: LiveStream, plan: Organization, owner: User
) -> None:
    comm = WebsocketCommunicator(
        application(), f"/ws/live/{stream.public_id}/chat?token=forged", headers=[PLAYER_ORIGIN]
    )
    assert await comm.connect() == (False, CLOSE_UNAUTHENTICATED)

    token = await database_sync_to_async(viewer_token)(stream)
    other, _ = await database_sync_to_async(
        __import__("apps.live.services", fromlist=["create_stream"]).create_stream
    )(plan, owner, {"title": "Other stream"})
    wrong = WebsocketCommunicator(
        application(), f"/ws/live/{other.public_id}/chat?token={token}", headers=[PLAYER_ORIGIN]
    )
    assert await wrong.connect() == (False, CLOSE_NOT_FOUND)

    evil = WebsocketCommunicator(
        application(),
        f"/ws/live/{stream.public_id}/chat?token={token}",
        headers=[(b"origin", b"https://evil.example")],
    )
    connected, _ = await evil.connect()
    assert not connected


async def test_chat_off_closes_the_socket(stream: LiveStream) -> None:
    token = await database_sync_to_async(viewer_token)(stream)
    await set_mode(stream, ChatMode.OFF)
    comm = WebsocketCommunicator(
        application(), f"/ws/live/{stream.public_id}/chat?token={token}", headers=[PLAYER_ORIGIN]
    )
    assert await comm.connect() == (False, CLOSE_FORBIDDEN)


# ----------------------------------------------------------------------------- messages


async def test_anonymous_chat_needs_a_name_then_broadcasts(stream: LiveStream) -> None:
    alice, hello = await connect_viewer(stream, await database_sync_to_async(viewer_token)(stream))
    assert hello["role"] == "viewer"
    assert hello["chat"] == {"mode": "anonymous", "slowMode": 0, "maxLength": 300}
    assert hello["me"]["needsName"] is True
    assert hello["me"]["canSend"] is True
    assert hello["history"] == []
    assert hello["polls"] == []
    bob, _ = await connect_viewer(
        stream, await database_sync_to_async(viewer_token)(stream, dev="dev-2")
    )

    error = await ask(alice, {"type": "send", "text": "hi"}, "error")
    assert error["code"] == "name_required"
    assert await ask(alice, {"type": "set_name", "name": "  Alice   L "}, "me") == {
        "type": "me",
        "name": "Alice L",
    }
    assert (await ask(alice, {"type": "set_name", "name": "A"}, "error"))["code"] == "invalid_name"
    await alice.send_json_to({"type": "send", "text": "  hello <b>world</b>\x07 "})
    seen = await until(bob, "message")
    assert seen["message"]["text"] == "hello <b>world</b>"  # stored as text; clients escape
    assert seen["message"]["author"] == {
        "id": hello["me"]["id"],
        "name": "Alice L",
        "role": "viewer",
    }
    assert "userId" not in seen["message"]["author"]
    assert (await ask(alice, {"type": "send", "text": "x" * 301}, "error"))["code"] == "too_long"
    assert (await ask(alice, {"type": "send", "text": "   "}, "error"))["code"] == "empty"
    assert await ask(alice, {"type": "ping"}, "pong") == {"type": "pong"}
    await alice.disconnect()
    await bob.disconnect()

    again, hello_again = await connect_viewer(
        stream, await database_sync_to_async(viewer_token)(stream)
    )
    assert [m["text"] for m in hello_again["history"]] == ["hello <b>world</b>"]
    assert hello_again["me"]["name"] == "Alice L"  # remembered for this device
    await again.disconnect()


async def test_history_is_the_last_50_messages(stream: LiveStream) -> None:
    def fill() -> None:
        for n in range(60):
            ChatMessage.unscoped.create(
                organization_id=stream.organization_id,
                stream=stream,
                author_key="a" * 16,
                author_name="Bot",
                text=f"m{n}",
            )

    await database_sync_to_async(fill)()
    comm, hello = await connect_viewer(stream, await database_sync_to_async(viewer_token)(stream))
    assert len(hello["history"]) == 50
    assert hello["history"][0]["text"] == "m10"
    assert hello["history"][-1]["text"] == "m59"
    await comm.disconnect()


async def test_authenticated_mode_uses_the_otp_identity(stream: LiveStream) -> None:
    await set_mode(stream, ChatMode.AUTHENTICATED)
    guest, hello = await connect_viewer(stream, await database_sync_to_async(viewer_token)(stream))
    assert hello["me"]["canSend"] is False
    assert hello["me"]["reason"] == "sign_in_required"
    assert (await ask(guest, {"type": "send", "text": "hi"}, "error"))["code"] == "read_only"
    token = await database_sync_to_async(viewer_token)(stream, user_id="u-42", name="Grace")
    member, hello = await connect_viewer(stream, token)
    assert hello["me"]["canSend"] is True
    assert hello["me"]["name"] == "Grace"
    assert (await ask(member, {"type": "set_name", "name": "Other"}, "error"))["code"] == (
        "name_fixed"
    )
    await member.send_json_to({"type": "send", "text": "Question about slide 3"})
    message = (await until(guest, "message"))["message"]
    assert message["author"]["name"] == "Grace"
    await guest.disconnect()
    await member.disconnect()


async def test_rate_limit_per_connection(stream: LiveStream) -> None:
    comm, _ = await connect_viewer(stream, await database_sync_to_async(viewer_token)(stream))
    await ask(comm, {"type": "set_name", "name": "Speedy"}, "me")
    for n in range(5):
        await comm.send_json_to({"type": "send", "text": f"m{n}"})
        await until(comm, "message")
    error = await ask(comm, {"type": "send", "text": "one too many"}, "error")
    assert error["code"] == "rate_limited"
    assert error["retryAfter"] >= 1
    await comm.disconnect()


# ----------------------------------------------------------------------------- moderation


async def test_moderator_socket_needs_manage_live(
    stream: LiveStream, make_member: Any, other_org: Organization
) -> None:
    from django.contrib.auth.models import AnonymousUser

    anon = WebsocketCommunicator(
        application(), f"/ws/live/{stream.public_id}/moderate/", headers=[APP_ORIGIN]
    )
    anon.scope["user"] = AnonymousUser()
    assert await anon.connect() == (False, CLOSE_UNAUTHENTICATED)
    analyst = await database_sync_to_async(make_member)(stream.organization, Role.ANALYST)
    comm = WebsocketCommunicator(
        application(), f"/ws/live/{stream.public_id}/moderate/", headers=[APP_ORIGIN]
    )
    comm.scope["user"] = analyst
    assert await comm.connect() == (False, CLOSE_FORBIDDEN)
    outsider = await database_sync_to_async(make_member)(other_org, Role.OWNER)
    comm = WebsocketCommunicator(
        application(), f"/ws/live/{stream.public_id}/moderate/", headers=[APP_ORIGIN]
    )
    comm.scope["user"] = outsider
    assert await comm.connect() == (False, CLOSE_FORBIDDEN)


async def test_moderation_delete_mute_slow_mode_and_clear(stream: LiveStream, owner: User) -> None:
    token = await database_sync_to_async(viewer_token)(stream, user_id="u-1", name="Vic")
    viewer, _ = await connect_viewer(stream, token)
    mod, mhello = await connect_mod(stream, owner)
    assert mhello["role"] == "moderator"
    assert mhello["mutes"] == []
    assert mhello["viewers"] == 0
    await ask(viewer, {"type": "set_name", "name": "Vic"}, "me")

    await viewer.send_json_to({"type": "send", "text": "spam"})
    seen = (await until(mod, "message"))["message"]
    assert seen["author"]["userId"] == "u-1"  # moderators see who it is
    author_id = seen["author"]["id"]

    await mod.send_json_to({"type": "send", "text": "Welcome!"})
    from_mod = (await until(viewer, "message"))["message"]
    while from_mod["text"] != "Welcome!":
        from_mod = (await until(viewer, "message"))["message"]
    assert from_mod["author"]["role"] == "moderator"

    await mod.send_json_to({"type": "delete", "messageId": seen["id"]})
    assert await until(viewer, "message_deleted") == {"type": "message_deleted", "id": seen["id"]}
    assert (await ask(mod, {"type": "delete", "messageId": seen["id"]}, "error"))["code"] == (
        "message_not_found"
    )

    await mod.send_json_to({"type": "mute", "authorId": author_id, "minutes": 10})
    muted = await until(viewer, "muted")
    assert muted["until"] is not None
    assert (await until(mod, "muted"))["mute"]["authorId"] == author_id
    assert (await ask(viewer, {"type": "send", "text": "still here"}, "error"))["code"] == "muted"
    assert (await ask(mod, {"type": "mute", "authorId": "nope"}, "error"))["code"] == (
        "invalid_author"
    )
    await mod.send_json_to({"type": "unmute", "authorId": author_id})
    assert await until(viewer, "unmuted") == {"type": "unmuted"}

    await mod.send_json_to({"type": "slow_mode", "seconds": 30})
    assert await until(viewer, "chat_settings") == {
        "type": "chat_settings",
        "mode": "anonymous",
        "slowMode": 30,
    }
    await viewer.send_json_to({"type": "send", "text": "first"})
    await until(viewer, "message")
    slow = await ask(viewer, {"type": "send", "text": "second"}, "error")
    assert slow["code"] == "slow_mode"
    assert slow["retryAfter"] == 30
    assert (await ask(mod, {"type": "slow_mode", "seconds": 9999}, "error"))["code"] == (
        "invalid_slow_mode"
    )

    await mod.send_json_to({"type": "clear"})
    assert await until(viewer, "chat_cleared") == {"type": "chat_cleared"}
    remaining = await database_sync_to_async(
        ChatMessage.unscoped.filter(stream=stream, deleted_at=None).count
    )()
    assert remaining == 0
    await viewer.disconnect()
    await mod.disconnect()


# ----------------------------------------------------------------------------- polls


async def test_poll_votes_are_one_per_viewer_with_live_results(
    stream: LiveStream, owner: User
) -> None:
    alice, _ = await connect_viewer(stream, await database_sync_to_async(viewer_token)(stream))
    bob, _ = await connect_viewer(
        stream, await database_sync_to_async(viewer_token)(stream, dev="dev-2")
    )
    poll = await database_sync_to_async(chat.create_poll)(
        stream, owner, {"question": "Pace of the class?", "options": ["Slower", "Good", "Faster"]}
    )
    await database_sync_to_async(chat.open_poll)(poll)
    shown = (await until(alice, "poll"))["poll"]
    assert shown["status"] == "open"
    assert shown["options"] == ["Slower", "Good", "Faster"]
    assert shown["results"] == {"counts": [0, 0, 0], "total": 0}
    assert shown["myVote"] is None

    assert await ask(alice, {"type": "vote", "pollId": poll.pk, "option": 1}, "vote_ok") == {
        "type": "vote_ok",
        "pollId": poll.pk,
        "option": 1,
    }
    pushed = await poll_where(bob, lambda p: p["results"]["total"] == 1)
    assert pushed["results"]["counts"] == [0, 1, 0]
    again = await ask(alice, {"type": "vote", "pollId": poll.pk, "option": 2}, "error")
    assert again["code"] == "already_voted"
    bad = await ask(bob, {"type": "vote", "pollId": poll.pk, "option": 7}, "error")
    assert bad["code"] == "invalid_option"
    await ask(bob, {"type": "vote", "pollId": poll.pk, "option": 2}, "vote_ok")
    # Inside the one-second throttle: a trailing push still delivers the final count.
    final = await poll_where(alice, lambda p: p["results"]["total"] == 2)
    assert final["results"]["counts"] == [0, 1, 1]

    await database_sync_to_async(chat.close_poll)(poll)
    assert (await poll_where(bob, lambda p: p["status"] == "closed"))["closedAt"]
    closed = await ask(bob, {"type": "vote", "pollId": poll.pk, "option": 0}, "error")
    assert closed["code"] == "poll_closed"

    rejoin, hello = await connect_viewer(stream, await database_sync_to_async(viewer_token)(stream))
    assert hello["polls"][0]["myVote"] == 1
    for comm in (alice, bob, rejoin):
        await comm.disconnect()


async def test_quiz_answer_is_hidden_until_revealed(stream: LiveStream, owner: User) -> None:
    viewer, _ = await connect_viewer(stream, await database_sync_to_async(viewer_token)(stream))
    mod, _ = await connect_mod(stream, owner)
    quiz = await database_sync_to_async(chat.create_poll)(
        stream,
        owner,
        {"kind": "quiz", "question": "2 + 2?", "options": ["3", "4"], "correct_option": 1},
    )
    draft = (await until(mod, "poll"))["poll"]
    assert draft["status"] == "draft"
    assert draft["correctOption"] == 1
    await database_sync_to_async(chat.open_poll)(quiz)
    shown = (await until(viewer, "poll"))["poll"]
    assert shown["results"] is None
    assert shown["correctOption"] is None
    assert (await until(mod, "poll"))["poll"]["results"] == {"counts": [0, 0], "total": 0}
    await ask(viewer, {"type": "vote", "pollId": quiz.pk, "option": 0}, "vote_ok")
    with pytest.raises(chat.ChatError):
        await database_sync_to_async(chat.reveal_poll)(quiz)  # close it first
    await database_sync_to_async(chat.close_poll)(quiz)
    closed = await poll_where(viewer, lambda p: p["status"] == "closed")
    assert closed["correctOption"] is None
    assert closed["results"] is None
    await database_sync_to_async(chat.reveal_poll)(quiz)
    revealed = await poll_where(viewer, lambda p: p["revealed"])
    assert revealed["revealed"] is True
    assert revealed["correctOption"] == 1
    assert revealed["results"] == {"counts": [1, 0], "total": 1}
    await viewer.disconnect()
    await mod.disconnect()


async def test_poll_validation(stream: LiveStream, owner: User) -> None:
    create = database_sync_to_async(chat.create_poll)
    with pytest.raises(chat.ChatError) as exc:
        await create(stream, owner, {"question": "One?", "options": ["only"]})
    assert exc.value.code == "invalid_options"
    with pytest.raises(chat.ChatError) as exc:
        await create(stream, owner, {"kind": "quiz", "question": "Quiz?", "options": ["a", "b"]})
    assert exc.value.code == "invalid_correct_option"
    poll = await create(stream, owner, {"question": "Fine?", "options": ["a", "b"]})
    assert poll.status == Poll.Status.DRAFT
    assert poll.correct_option is None
    await asyncio.sleep(0)
