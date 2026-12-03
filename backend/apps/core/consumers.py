"""Notifications WebSocket: one connection per dashboard tab.

The client connects to ``/ws/notifications/`` with its session cookie. The consumer joins the
user's group and one group per organization the user belongs to; server code pushes events with
``apps.core.realtime.notify_org`` / ``notify_user``.
"""

from __future__ import annotations

from typing import Any

from channels.db import database_sync_to_async
from channels.generic.websocket import AsyncJsonWebsocketConsumer

from apps.core.realtime import org_group, user_group

CLOSE_UNAUTHENTICATED = 4401


class NotificationsConsumer(AsyncJsonWebsocketConsumer):
    groups_joined: list[str]

    async def connect(self) -> None:
        user = self.scope.get("user")
        if user is None or not user.is_authenticated:
            await self.close(code=CLOSE_UNAUTHENTICATED)
            return
        org_ids = await self._org_ids(user.pk)
        self.groups_joined = [user_group(user.pk), *(org_group(o) for o in org_ids)]
        for group in self.groups_joined:
            await self.channel_layer.group_add(group, self.channel_name)
        await self.accept()
        await self.send_json({"type": "hello", "organizations": [str(o) for o in org_ids]})

    async def disconnect(self, code: int) -> None:
        for group in getattr(self, "groups_joined", []):
            await self.channel_layer.group_discard(group, self.channel_name)

    async def receive_json(self, content: Any, **kwargs: Any) -> None:
        if isinstance(content, dict) and content.get("type") == "ping":
            await self.send_json({"type": "pong"})

    async def notify(self, event: dict[str, Any]) -> None:
        """Handler for ``{"type": "notify", "payload": {...}}`` group messages."""
        await self.send_json(event["payload"])

    @database_sync_to_async
    def _org_ids(self, user_id: int) -> list[Any]:
        from apps.accounts.models import Membership

        return list(
            Membership.objects.filter(user_id=user_id, organization__is_active=True).values_list(
                "organization_id", flat=True
            )
        )
