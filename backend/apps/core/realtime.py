"""Push events to connected dashboards from sync code (views, Celery tasks)."""

from __future__ import annotations

from typing import Any

from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer


def user_group(user_id: Any) -> str:
    return f"user.{user_id}"


def org_group(org_id: Any) -> str:
    return f"org.{org_id}"


def _send(group: str, payload: dict[str, Any]) -> None:
    layer = get_channel_layer()
    if layer is None:
        return
    async_to_sync(layer.group_send)(group, {"type": "notify", "payload": payload})


def notify_org(org_id: Any, payload: dict[str, Any]) -> None:
    """e.g. ``notify_org(org.id, {"type": "video.progress", "videoId": ..., "percent": 42})``."""
    _send(org_group(org_id), payload)


def notify_user(user_id: Any, payload: dict[str, Any]) -> None:
    _send(user_group(user_id), payload)
