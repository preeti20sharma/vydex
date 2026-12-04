"""Live chat WebSockets.

``ws/live/{stream id}/chat?token=…``  viewers, with the chat token from their playback session
``ws/live/{stream id}/moderate/``     the dashboard, with the session cookie (*Manage live*)

Every frame is JSON with a ``type``. The full protocol, both directions, is in README "Live
streaming". Close codes: 4401 bad or missing credentials, 4403 not allowed (chat off, no
permission), 4404 unknown stream.
"""

from __future__ import annotations

import asyncio
from typing import Any
from urllib.parse import parse_qs

from channels.db import database_sync_to_async
from channels.generic.websocket import AsyncJsonWebsocketConsumer

from apps.core.exceptions import ServiceError
from apps.developers import ratelimit

from . import chat, gating, services
from .models import ChatMode, LiveStream, Poll

CLOSE_UNAUTHENTICATED = 4401
CLOSE_FORBIDDEN = 4403
CLOSE_NOT_FOUND = 4404


def _stream_brief(stream: LiveStream) -> dict[str, Any]:
    return {
        "id": stream.public_id,
        "title": stream.title,
        "status": stream.status,
    }


def _chat_brief(stream: LiveStream, mode: str) -> dict[str, Any]:
    return {
        "mode": mode,
        "slowMode": stream.slow_mode_seconds,
        "maxLength": chat.ChatMessage.MAX_LENGTH,
    }


class _ChatConsumer(AsyncJsonWebsocketConsumer):
    stream: LiveStream
    groups_joined: list[str]

    async def disconnect(self, code: int) -> None:
        for group in getattr(self, "groups_joined", []):
            await self.channel_layer.group_discard(group, self.channel_name)

    async def _join(self, *groups: str) -> None:
        self.groups_joined = list(groups)
        for group in groups:
            await self.channel_layer.group_add(group, self.channel_name)

    async def chat_event(self, event: dict[str, Any]) -> None:
        """Handler for ``{"type": "chat.event", "payload": {...}}`` group messages."""
        payload = event["payload"]
        if payload.get("type") == "chat_settings":
            self.stream.chat_mode = payload.get("mode", self.stream.chat_mode)
            self.stream.slow_mode_seconds = int(payload.get("slowMode") or 0)
        await self.send_json(payload)

    async def _error(self, error: chat.ChatError) -> None:
        await self.send_json(error.as_event())

    async def _rate_limited(self) -> bool:
        decision = await database_sync_to_async(ratelimit.take)(f"chat:{self.channel_name}", "chat")
        if decision.allowed:
            return False
        await self._error(
            chat.ChatError(
                "rate_limited", "You're sending messages too fast.", decision.retry_after
            )
        )
        return True

    @database_sync_to_async
    def _refresh_stream(self) -> LiveStream | None:
        return LiveStream.unscoped.select_related("organization").filter(pk=self.stream.pk).first()


# ============================================================================= viewers


class ViewerChatConsumer(_ChatConsumer):
    author: chat.Author
    can_send: bool
    cannot_send_reason: str

    async def connect(self) -> None:
        stream_id = self.scope["url_route"]["kwargs"]["stream_id"]
        query = parse_qs((self.scope.get("query_string") or b"").decode())
        token_data = chat.read_token((query.get("token") or [""])[0])
        if token_data is None:
            await self.close(code=CLOSE_UNAUTHENTICATED)
            return
        found = await self._load(stream_id, token_data)
        if found is None:
            await self.close(code=CLOSE_NOT_FOUND)
            return
        stream, mode = found
        if mode == ChatMode.OFF:
            await self.close(code=CLOSE_FORBIDDEN)
            return
        self.stream = stream
        self.author, self.can_send, self.cannot_send_reason = chat.viewer_author(stream, token_data)
        await self._join(
            chat.viewers_group(stream.pk), chat.viewer_group(stream.pk, self.author.key)
        )
        await self.accept()
        await self.send_json(await self._hello(mode))

    @database_sync_to_async
    def _load(self, stream_id: str, token_data: dict[str, Any]) -> tuple[LiveStream, str] | None:
        stream_pk = token_data.get("s")
        if not isinstance(stream_pk, int):
            return None
        stream = (
            LiveStream.unscoped.select_related("organization")
            .filter(public_id=stream_id, pk=stream_pk)
            .first()
        )
        if stream is None:
            return None
        return stream, chat.mode_for(stream)

    @database_sync_to_async
    def _hello(self, mode: str) -> dict[str, Any]:
        mute = chat.mute_for(self.stream, self.author.key)
        return {
            "type": "hello",
            "role": "viewer",
            "stream": _stream_brief(self.stream),
            "chat": _chat_brief(self.stream, mode),
            "me": {
                "id": self.author.key,
                "name": self.author.name or None,
                "canSend": self.can_send,
                "reason": self.cannot_send_reason or None,
                "needsName": self.can_send
                and self.stream.chat_mode == ChatMode.ANONYMOUS
                and not self.author.name,
                "muted": mute is not None,
                "mutedUntil": chat.iso(mute.until) if mute else None,
            },
            "history": chat.history(self.stream),
            "polls": chat.viewer_polls(self.stream, self.author.key),
        }

    async def receive_json(self, content: Any, **kwargs: Any) -> None:
        if not isinstance(content, dict):
            return
        kind = content.get("type")
        if kind == "ping":
            await self.send_json({"type": "pong"})
            return
        try:
            if kind == "set_name":
                await self._set_name(content.get("name"))
            elif kind == "send":
                if await self._rate_limited():
                    return
                await self._send_message(content.get("text"))
            elif kind == "vote":
                if await self._rate_limited():
                    return
                await self._vote(content.get("pollId"), content.get("option"))
            else:
                raise chat.ChatError("unknown_type", "Unknown message type.")
        except chat.ChatError as exc:
            await self._error(exc)

    async def _set_name(self, value: Any) -> None:
        if self.stream.chat_mode != ChatMode.ANONYMOUS:
            raise chat.ChatError("name_fixed", "In this chat your name comes from your sign-in.")
        name = chat.clean_name(value)
        self.author.name = name
        await database_sync_to_async(chat.remember_name)(self.stream.pk, self.author.key, name)
        await self.send_json({"type": "me", "name": name})

    async def _send_message(self, text: Any) -> None:
        if not self.can_send:
            raise chat.ChatError("read_only", "Only signed-in viewers can chat here.", 0)
        stream = await self._refresh_stream()
        if stream is None:
            raise chat.ChatError("stream_unavailable", "This live stream is no longer available.")
        self.stream = stream
        if await database_sync_to_async(chat.mode_for)(stream) == ChatMode.OFF:
            raise chat.ChatError("chat_off", "Chat is turned off for this stream.")
        await database_sync_to_async(chat.post)(stream, self.author, text)

    async def _vote(self, poll_id: Any, option: Any) -> None:
        poll, choice = await database_sync_to_async(chat.vote)(
            self.stream, poll_id, self.author.key, option
        )
        await self.send_json({"type": "vote_ok", "pollId": poll.pk, "option": choice})
        await self._push_results(poll.pk)

    async def _push_results(self, poll_id: int) -> None:
        """Results go out at most once a second per poll; a vote that arrives inside that
        second schedules one trailing broadcast so the final count is always sent."""
        if await database_sync_to_async(chat.should_push)(poll_id):
            await database_sync_to_async(_push_poll_by_id)(poll_id)
            return
        if await database_sync_to_async(_claim_trailing)(poll_id):
            task = asyncio.ensure_future(_trailing_push(poll_id))
            _PENDING.add(task)
            task.add_done_callback(_PENDING.discard)


# Trailing poll pushes in flight (a reference keeps them from being garbage collected).
_PENDING: set[asyncio.Future[None]] = set()


def _push_poll_by_id(poll_id: int) -> None:
    poll = Poll.unscoped.filter(pk=poll_id).first()
    if poll is not None:
        chat.push_poll(poll)


def _claim_trailing(poll_id: int) -> bool:
    from django.core.cache import cache

    return bool(cache.add(f"poll-trailing:{poll_id}", 1, chat.POLL_PUSH_SECONDS + 1))


async def _trailing_push(poll_id: int) -> None:
    await asyncio.sleep(chat.POLL_PUSH_SECONDS)
    await database_sync_to_async(_push_poll_by_id)(poll_id)


# ============================================================================= moderators


class ModeratorChatConsumer(_ChatConsumer):
    """The dashboard's moderation socket: sees every event with the moderator view (author
    userIds, quiz results before reveal) and can send, delete, mute, set slow mode and clear."""

    user: Any

    async def connect(self) -> None:
        user = self.scope.get("user")
        if user is None or not user.is_authenticated:
            await self.close(code=CLOSE_UNAUTHENTICATED)
            return
        stream_id = self.scope["url_route"]["kwargs"]["stream_id"]
        stream = await self._load(stream_id, user)
        if stream is None:
            await self.close(code=CLOSE_FORBIDDEN)
            return
        self.user = user
        self.stream = stream
        await self._join(chat.mods_group(stream.pk))
        await self.accept()
        await self.send_json(await self._hello())

    @database_sync_to_async
    def _load(self, stream_id: str, user: Any) -> LiveStream | None:
        from apps.accounts.models import Membership
        from apps.core.roles import Capability, role_has

        stream = (
            LiveStream.unscoped.select_related("organization").filter(public_id=stream_id).first()
        )
        if stream is None:
            return None
        membership = Membership.objects.filter(
            user=user, organization_id=stream.organization_id, organization__is_active=True
        ).first()
        if membership is None or not role_has(membership.role, Capability.MANAGE_LIVE):
            return None
        return stream

    @database_sync_to_async
    def _hello(self) -> dict[str, Any]:
        polls = Poll.unscoped.filter(stream=self.stream).order_by("-created_at")[:20]
        return {
            "type": "hello",
            "role": "moderator",
            "stream": _stream_brief(self.stream),
            "chat": _chat_brief(self.stream, chat.mode_for(self.stream)),
            "me": {"id": chat.moderator(self.user).key, "name": chat.moderator(self.user).name},
            "history": chat.history(self.stream, moderator_view=True),
            "polls": [chat.poll_view(p, True) for p in reversed(list(polls))],
            "mutes": [chat.mute_view(m) for m in chat.mutes(self.stream)],
            "viewers": services.viewers(self.stream),
        }

    async def receive_json(self, content: Any, **kwargs: Any) -> None:
        if not isinstance(content, dict):
            return
        kind = content.get("type")
        if kind == "ping":
            await self.send_json({"type": "pong"})
            return
        try:
            await database_sync_to_async(self._act)(kind, content)
        except chat.ChatError as exc:
            await self._error(exc)
        except ServiceError as exc:  # slow mode out of range
            code = getattr(exc.detail, "code", None) or "invalid"
            await self._error(chat.ChatError(str(code), str(exc.detail)))

    def _act(self, kind: Any, content: dict[str, Any]) -> None:
        stream = LiveStream.unscoped.select_related("organization").get(pk=self.stream.pk)
        self.stream = stream
        if kind == "send":
            if not gating.access(stream.organization).allowed:
                raise chat.ChatError("live_unavailable", "Live streaming is not in your plan.")
            chat.post(stream, chat.moderator(self.user), content.get("text"))
        elif kind == "delete":
            if not chat.delete_message(stream, content.get("messageId"), self.user):
                raise chat.ChatError("message_not_found", "That message is already gone.")
        elif kind == "mute":
            chat.mute(stream, content.get("authorId"), content.get("minutes"), self.user)
        elif kind == "unmute":
            chat.unmute(stream, content.get("authorId"))
        elif kind == "slow_mode":
            chat.set_slow_mode(stream, content.get("seconds"))
        elif kind == "clear":
            chat.clear(stream, self.user)
        else:
            raise chat.ChatError("unknown_type", "Unknown message type.")
