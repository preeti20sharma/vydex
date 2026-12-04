"""Live chat, moderation, polls and quizzes. The WebSocket consumers (``apps.live.consumers``) and
the dashboard API call these functions; they are synchronous and tenant-free (``unscoped``
queries on the stream).

**Identity.** A viewer's chat token is minted with their playback session (``session_chat``) and
signed with ``SECRET_KEY``. It names the stream and an opaque ``author key``: from the OTP's
``userId`` when there is one, else from the viewer's device (browser fingerprint and IP), so a
reload does not escape a mute. In ``authenticated`` mode only viewers whose OTP carries a
``userId`` can send, under the OTP's ``name`` (or the userId). In ``anonymous`` mode viewers pick
a display name first. Viewers never see each other's userIds; moderators do.

**Text** is stored as plain text, at most ``ChatMessage.MAX_LENGTH`` characters, with control
characters removed. Clients must escape it when they render it.

**Groups** (Channels): ``live.{stream}.viewers`` gets the viewer view of each event,
``live.{stream}.mods`` the moderator view, and ``live.{stream}.v.{author key}`` the events meant
for one viewer (a mute).
"""

from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass
from datetime import timedelta
from typing import TYPE_CHECKING, Any
from urllib.parse import quote

from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from django.conf import settings
from django.core import signing
from django.core.cache import cache
from django.db import IntegrityError, transaction
from django.utils import timezone

from . import gating
from .models import ChatMessage, ChatMode, ChatMute, LiveSession, LiveStream, Poll, PollVote

if TYPE_CHECKING:
    from apps.accounts.models import User

TOKEN_SALT = "vaultstream.live.chat"  # noqa: S105  (a signing salt, not a secret)
HISTORY = 50
NAME_MIN, NAME_MAX = 2, 30
MAX_MUTE_MINUTES = 7 * 24 * 60
OPTION_MAX = 80
POLL_PUSH_SECONDS = 1
_CONTROL = re.compile(r"[\x00-\x08\x0b-\x1f\x7f​-‏‪-‮⁦-⁩]")


class ChatError(Exception):
    def __init__(self, code: str, message: str, retry_after: int = 0) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.retry_after = retry_after

    def as_event(self) -> dict[str, Any]:
        event: dict[str, Any] = {"type": "error", "code": self.code, "message": self.message}
        if self.retry_after:
            event["retryAfter"] = self.retry_after
        return event


@dataclass
class Author:
    key: str
    name: str
    role: str = ChatMessage.Role.VIEWER
    user_id: str = ""


def iso(value: Any) -> str | None:
    return value.isoformat().replace("+00:00", "Z") if value else None


# ============================================================================= groups


def viewers_group(stream_pk: Any) -> str:
    return f"live.{stream_pk}.viewers"


def mods_group(stream_pk: Any) -> str:
    return f"live.{stream_pk}.mods"


def viewer_group(stream_pk: Any, author_key: str) -> str:
    return f"live.{stream_pk}.v.{author_key}"


def _send(group: str, payload: dict[str, Any]) -> None:
    layer = get_channel_layer()
    if layer is None:
        return
    async_to_sync(layer.group_send)(group, {"type": "chat.event", "payload": payload})


def broadcast(
    stream_pk: Any, viewer_payload: dict[str, Any], mod_payload: dict[str, Any] | None = None
) -> None:
    """Send an event to everyone in the stream's chat (moderators may get a fuller view)."""
    _send(viewers_group(stream_pk), viewer_payload)
    _send(mods_group(stream_pk), mod_payload if mod_payload is not None else viewer_payload)


def to_mods(stream_pk: Any, payload: dict[str, Any]) -> None:
    _send(mods_group(stream_pk), payload)


def to_viewer(stream_pk: Any, author_key: str, payload: dict[str, Any]) -> None:
    _send(viewer_group(stream_pk, author_key), payload)


# ============================================================================= identity


def author_key(org_id: Any, kind: str, value: str) -> str:
    return hashlib.sha256(f"{org_id}:{kind}:{value}".encode()).hexdigest()[:16]


def moderator(user: User) -> Author:
    name = (getattr(user, "full_name", "") or user.email.split("@", 1)[0] or "Moderator")[:NAME_MAX]
    return Author(
        key="m" + hashlib.sha256(f"mod:{user.pk}".encode()).hexdigest()[:15],
        name=name,
        role=ChatMessage.Role.MODERATOR,
    )


def ws_base() -> str:
    configured = str(getattr(settings, "LIVE_CHAT_WS_URL", "") or "")
    if configured:
        return configured.rstrip("/")
    api = str(settings.API_URL).rstrip("/")
    if api.startswith("https://"):
        return "wss://" + api[len("https://") :]
    if api.startswith("http://"):
        return "ws://" + api[len("http://") :]
    return api


def ws_url(stream_public_id: str, token: str) -> str:
    return f"{ws_base()}/ws/live/{stream_public_id}/chat?token={quote(token, safe='')}"


def remembered_name(stream_pk: Any, key: str) -> str:
    return str(cache.get(f"chat-name:{stream_pk}:{key}") or "")


def remember_name(stream_pk: Any, key: str, name: str) -> None:
    cache.set(f"chat-name:{stream_pk}:{key}", name, timeout=int(settings.PLAYBACK_SESSION_TTL))


def mode_for(stream: LiveStream, access: gating.LiveAccess | None = None) -> str:
    access = access or gating.access(stream.organization)
    return stream.chat_mode if access.has(gating.CHAT) else ChatMode.OFF


def session_chat(
    stream: LiveStream,
    claims: dict[str, Any],
    session: dict[str, Any],
    access: gating.LiveAccess,
) -> dict[str, Any]:
    """The ``chat`` block of a live playback session."""
    mode = mode_for(stream, access)
    base: dict[str, Any] = {
        "mode": mode,
        "url": None,
        "token": None,
        "canSend": False,
        "needsName": False,
        "name": None,
        "slowMode": stream.slow_mode_seconds,
        "maxLength": ChatMessage.MAX_LENGTH,
    }
    if mode == ChatMode.OFF:
        return base
    org_id = str(stream.organization_id)
    user_id = str(claims.get("userId") or "")
    if user_id:
        key = author_key(org_id, "u", user_id)
    else:
        key = author_key(org_id, "d", str(session.get("dev") or session.get("sid")))
    name = str(claims.get("name") or user_id)[:NAME_MAX] if user_id else ""
    token = signing.dumps(
        {"s": stream.pk, "k": key, "u": user_id[:128], "n": name},
        salt=TOKEN_SALT,
        compress=True,
    )
    if mode == ChatMode.AUTHENTICATED:
        shown = name or None
        can_send, needs_name = bool(user_id), False
    else:
        shown = remembered_name(stream.pk, key) or None
        can_send, needs_name = True, shown is None
    return {
        **base,
        "url": ws_url(stream.public_id, token),
        "token": token,
        "canSend": can_send,
        "needsName": needs_name,
        "name": shown,
    }


def read_token(token: str) -> dict[str, Any] | None:
    if not token or len(token) > 2000:
        return None
    try:
        data = signing.loads(token, salt=TOKEN_SALT, max_age=int(settings.PLAYBACK_SESSION_TTL))
    except signing.BadSignature:
        return None
    return data if isinstance(data, dict) and "s" in data and "k" in data else None


def viewer_author(stream: LiveStream, token_data: dict[str, Any]) -> tuple[Author, bool, str]:
    """``(author, can_send, reason)`` for a viewer under the stream's current chat mode."""
    key = str(token_data["k"])
    user_id = str(token_data.get("u") or "")
    if stream.chat_mode == ChatMode.AUTHENTICATED:
        name = str(token_data.get("n") or user_id)[:NAME_MAX]
        author = Author(key=key, name=name, user_id=user_id)
        return author, bool(user_id), "" if user_id else "sign_in_required"
    name = remembered_name(stream.pk, key)
    return Author(key=key, name=name, user_id=user_id), True, ""


# ============================================================================= text


def clean_text(value: Any) -> str:
    text = _CONTROL.sub("", str(value or "")).replace("\r", "")
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def clean_name(value: Any) -> str:
    name = " ".join(_CONTROL.sub("", str(value or "")).split())
    if not NAME_MIN <= len(name) <= NAME_MAX:
        raise ChatError(
            "invalid_name", f"Pick a display name of {NAME_MIN} to {NAME_MAX} characters."
        )
    return name


# ============================================================================= messages


def message_view(message: ChatMessage, moderator_view: bool = False) -> dict[str, Any]:
    author: dict[str, Any] = {
        "id": message.author_key,
        "name": message.author_name,
        "role": message.role,
    }
    if moderator_view:
        author["userId"] = message.author_user_id or None
    return {
        "id": message.pk,
        "author": author,
        "text": message.text,
        "createdAt": iso(message.created_at),
    }


def history(
    stream: LiveStream, moderator_view: bool = False, limit: int = HISTORY
) -> list[dict[str, Any]]:
    rows = ChatMessage.unscoped.filter(stream=stream, deleted_at=None).order_by("-pk")[:limit]
    return [message_view(m, moderator_view) for m in reversed(list(rows))]


def mute_for(stream: LiveStream, key: str) -> ChatMute | None:
    mute = ChatMute.unscoped.filter(stream=stream, author_key=key).first()
    if mute is None:
        return None
    if mute.until is not None and mute.until <= timezone.now():
        return None
    return mute


def check_can_send(stream: LiveStream, author: Author) -> None:
    if author.role == ChatMessage.Role.MODERATOR:
        return
    if stream.chat_mode == ChatMode.OFF:
        raise ChatError("chat_off", "Chat is turned off for this stream.")
    if not author.name:
        raise ChatError("name_required", "Pick a display name before you chat.")
    mute = mute_for(stream, author.key)
    if mute is not None:
        raise ChatError("muted", "A moderator muted you in this chat.")
    seconds = int(stream.slow_mode_seconds or 0)
    if seconds and not cache.add(f"chat-slow:{stream.pk}:{author.key}", 1, seconds):
        raise ChatError(
            "slow_mode", f"Slow mode is on: one message every {seconds} seconds.", seconds
        )


def post(stream: LiveStream, author: Author, text: Any) -> ChatMessage:
    """Validate, store and broadcast one message."""
    body = clean_text(text)
    if not body:
        raise ChatError("empty", "Type a message first.")
    if len(body) > ChatMessage.MAX_LENGTH:
        raise ChatError("too_long", f"Messages can be up to {ChatMessage.MAX_LENGTH} characters.")
    check_can_send(stream, author)
    session = LiveSession.unscoped.filter(stream=stream, status=LiveSession.Status.ACTIVE).first()
    message = ChatMessage.unscoped.create(
        organization_id=stream.organization_id,
        stream=stream,
        session=session,
        author_key=author.key,
        author_user_id=author.user_id[:128],
        author_name=author.name[:40],
        role=author.role,
        text=body,
    )
    broadcast(
        stream.pk,
        {"type": "message", "message": message_view(message)},
        {"type": "message", "message": message_view(message, True)},
    )
    return message


def delete_message(stream: LiveStream, message_id: Any, user: User | None) -> bool:
    try:
        pk = int(message_id)
    except (TypeError, ValueError):
        return False
    done = ChatMessage.unscoped.filter(stream=stream, pk=pk, deleted_at=None).update(
        deleted_at=timezone.now(), deleted_by=user
    )
    if done:
        broadcast(stream.pk, {"type": "message_deleted", "id": pk})
    return bool(done)


def clear(stream: LiveStream, user: User | None) -> int:
    count = ChatMessage.unscoped.filter(stream=stream, deleted_at=None).update(
        deleted_at=timezone.now(), deleted_by=user
    )
    broadcast(stream.pk, {"type": "chat_cleared"})
    return count


def mute_view(mute: ChatMute) -> dict[str, Any]:
    return {
        "authorId": mute.author_key,
        "name": mute.author_name,
        "until": iso(mute.until),
        "createdAt": iso(mute.created_at),
    }


def mute(stream: LiveStream, key: Any, minutes: Any, user: User | None) -> ChatMute:
    key = str(key or "")[:32]
    if not re.fullmatch(r"[0-9a-f]{16}", key):
        raise ChatError("invalid_author", "Mute a viewer by the author id of their message.")
    until = None
    if minutes not in (None, "", 0):
        try:
            span = int(minutes)
        except (TypeError, ValueError) as exc:
            raise ChatError("invalid_minutes", "Give the mute length in minutes.") from exc
        if not 1 <= span <= MAX_MUTE_MINUTES:
            raise ChatError("invalid_minutes", "A mute lasts 1 minute to 7 days, or until lifted.")
        until = timezone.now() + timedelta(minutes=span)
    last = (
        ChatMessage.unscoped.filter(stream=stream, author_key=key)
        .order_by("-created_at")
        .values_list("author_name", flat=True)
        .first()
    )
    row, _ = ChatMute.unscoped.update_or_create(
        stream=stream,
        author_key=key,
        defaults={
            "organization_id": stream.organization_id,
            "author_name": last or remembered_name(stream.pk, key),
            "until": until,
            "created_by": user,
        },
    )
    to_viewer(stream.pk, key, {"type": "muted", "until": iso(until)})
    to_mods(stream.pk, {"type": "muted", "mute": mute_view(row)})
    return row


def unmute(stream: LiveStream, key: Any) -> bool:
    done, _ = ChatMute.unscoped.filter(stream=stream, author_key=str(key or "")).delete()
    if done:
        to_viewer(stream.pk, str(key), {"type": "unmuted"})
        to_mods(stream.pk, {"type": "unmuted", "authorId": str(key)})
    return bool(done)


def mutes(stream: LiveStream) -> list[ChatMute]:
    now = timezone.now()
    return [
        m
        for m in ChatMute.unscoped.filter(stream=stream).order_by("-created_at")
        if m.until is None or m.until > now
    ]


def set_slow_mode(stream: LiveStream, seconds: Any) -> LiveStream:
    from .services import _slow_mode

    stream.slow_mode_seconds = _slow_mode(seconds)
    LiveStream.unscoped.filter(pk=stream.pk).update(
        slow_mode_seconds=stream.slow_mode_seconds, updated_at=timezone.now()
    )
    settings_changed(stream)
    return stream


def settings_changed(stream: LiveStream) -> None:
    broadcast(
        stream.pk,
        {"type": "chat_settings", "mode": stream.chat_mode, "slowMode": stream.slow_mode_seconds},
    )


# ============================================================================= polls


def poll_view(
    poll: Poll,
    moderator_view: bool = False,
    counts: list[int] | None = None,
    my_vote: int | None = None,
) -> dict[str, Any]:
    tally = counts if counts is not None else poll.counts()
    results = {"counts": tally, "total": sum(tally)}
    quiz = poll.kind == Poll.Kind.QUIZ
    visible = moderator_view or not quiz or poll.revealed
    view: dict[str, Any] = {
        "id": poll.pk,
        "kind": poll.kind,
        "question": poll.question,
        "options": list(poll.options or []),
        "status": poll.status,
        "revealed": poll.revealed,
        "results": results if visible else None,
        "totalVotes": results["total"],
        "correctOption": (
            poll.correct_option if quiz and (moderator_view or poll.revealed) else None
        ),
        "openedAt": iso(poll.opened_at),
        "closedAt": iso(poll.closed_at),
    }
    if not moderator_view:
        view["myVote"] = my_vote
    return view


def push_poll(poll: Poll, counts: list[int] | None = None) -> None:
    tally = counts if counts is not None else poll.counts()
    broadcast(
        poll.stream_id,
        {"type": "poll", "poll": poll_view(poll, counts=tally)},
        {"type": "poll", "poll": poll_view(poll, True, counts=tally)},
    )


def viewer_polls(stream: LiveStream, voter_key: str) -> list[dict[str, Any]]:
    polls = list(
        Poll.unscoped.filter(stream=stream, status__in=[Poll.Status.OPEN, Poll.Status.CLOSED])
        .exclude(opened_at=None)
        .order_by("-opened_at")[:5]
    )
    votes = dict(
        PollVote.unscoped.filter(poll__in=polls, voter_key=voter_key).values_list(
            "poll_id", "option"
        )
    )
    return [poll_view(p, my_vote=votes.get(p.pk)) for p in reversed(polls)]


def _clean_poll(data: dict[str, Any], poll: Poll) -> None:
    if "kind" in data:
        if data["kind"] not in Poll.Kind.values:
            raise ChatError("invalid_kind", "A poll's kind is poll or quiz.")
        poll.kind = data["kind"]
    if "question" in data:
        question = " ".join(str(data["question"] or "").split())
        if not 3 <= len(question) <= 200:
            raise ChatError("invalid_question", "Write a question of 3 to 200 characters.")
        poll.question = question
    if "options" in data:
        raw = data["options"]
        if not isinstance(raw, list):
            raise ChatError("invalid_options", "Give the answers as a list.")
        options = [" ".join(str(o or "").split()) for o in raw]
        if not Poll.MIN_OPTIONS <= len(options) <= Poll.MAX_OPTIONS:
            raise ChatError(
                "invalid_options", f"Give {Poll.MIN_OPTIONS} to {Poll.MAX_OPTIONS} answers."
            )
        if any(not 1 <= len(o) <= OPTION_MAX for o in options):
            raise ChatError("invalid_options", f"Each answer is 1 to {OPTION_MAX} characters.")
        poll.options = options
    if "correct_option" in data:
        value = data["correct_option"]
        poll.correct_option = None if value in (None, "") else int(value)
    if poll.kind == Poll.Kind.QUIZ:
        if poll.correct_option is None or not 0 <= poll.correct_option < len(poll.options):
            raise ChatError("invalid_correct_option", "Mark which answer of the quiz is right.")
    else:
        poll.correct_option = None


def create_poll(stream: LiveStream, user: User | None, data: dict[str, Any]) -> Poll:
    gating.require_feature(gating.require(stream.organization), gating.POLLS, "Polls and quizzes")
    if Poll.unscoped.filter(stream=stream).count() >= Poll.MAX_PER_STREAM:
        raise ChatError("poll_limit", f"A stream can have up to {Poll.MAX_PER_STREAM} polls.")
    poll = Poll(organization_id=stream.organization_id, stream=stream, created_by=user)
    _clean_poll({"kind": Poll.Kind.POLL, "options": [], **data}, poll)
    poll.save()
    to_mods(
        stream.pk, {"type": "poll", "poll": poll_view(poll, True, counts=[0] * len(poll.options))}
    )
    return poll


def update_poll(poll: Poll, data: dict[str, Any]) -> Poll:
    if poll.status != Poll.Status.DRAFT:
        raise ChatError("poll_not_draft", "Only a draft poll can be edited.")
    _clean_poll(data, poll)
    poll.save()
    to_mods(poll.stream_id, {"type": "poll", "poll": poll_view(poll, True)})
    return poll


def delete_poll(poll: Poll) -> None:
    pk, stream_pk, shown = poll.pk, poll.stream_id, poll.status != Poll.Status.DRAFT
    poll.delete()
    if shown:
        broadcast(stream_pk, {"type": "poll_removed", "id": pk})
    else:
        to_mods(stream_pk, {"type": "poll_removed", "id": pk})


def open_poll(poll: Poll) -> Poll:
    gating.require_feature(
        gating.require(poll.stream.organization), gating.POLLS, "Polls and quizzes"
    )
    if poll.status != Poll.Status.DRAFT:
        raise ChatError("poll_not_draft", "This poll was already opened.")
    poll.status = Poll.Status.OPEN
    poll.opened_at = timezone.now()
    poll.save(update_fields=["status", "opened_at", "updated_at"])
    push_poll(poll)
    return poll


def close_poll(poll: Poll) -> Poll:
    if poll.status != Poll.Status.OPEN:
        raise ChatError("poll_not_open", "This poll is not open.")
    poll.status = Poll.Status.CLOSED
    poll.closed_at = timezone.now()
    poll.save(update_fields=["status", "closed_at", "updated_at"])
    push_poll(poll)
    return poll


def reveal_poll(poll: Poll) -> Poll:
    """Show a quiz's results and right answer to viewers (after it closes). A poll's results are
    always live, so revealing one only marks it."""
    if poll.kind == Poll.Kind.QUIZ and poll.status != Poll.Status.CLOSED:
        raise ChatError("poll_not_closed", "Close the quiz before you reveal the answer.")
    if poll.status == Poll.Status.DRAFT:
        raise ChatError("poll_not_open", "Open the poll first.")
    poll.revealed = True
    poll.save(update_fields=["revealed", "updated_at"])
    push_poll(poll)
    return poll


def vote(stream: LiveStream, poll_id: Any, voter_key: str, option: Any) -> tuple[Poll, int]:
    """Record one viewer's answer. Returns the poll and the option counted."""
    try:
        pk, choice = int(poll_id), int(option)
    except (TypeError, ValueError) as exc:
        raise ChatError("invalid_vote", "Send pollId and option as numbers.") from exc
    poll = Poll.unscoped.filter(stream=stream, pk=pk).first()
    if poll is None or poll.status == Poll.Status.DRAFT:
        raise ChatError("poll_not_found", "This poll does not exist.")
    if poll.status != Poll.Status.OPEN:
        raise ChatError("poll_closed", "This poll has closed.")
    if not 0 <= choice < len(poll.options or []):
        raise ChatError("invalid_option", "Pick one of the poll's answers.")
    try:
        with transaction.atomic():
            PollVote.unscoped.create(
                organization_id=stream.organization_id,
                poll=poll,
                voter_key=voter_key,
                option=choice,
            )
    except IntegrityError as exc:
        raise ChatError("already_voted", "You already answered this poll.") from exc
    return poll, choice


def should_push(poll_id: int) -> bool:
    """At most one results broadcast per poll per second; the consumer sends a trailing one."""
    return bool(cache.add(f"poll-push:{poll_id}", 1, POLL_PUSH_SECONDS))
