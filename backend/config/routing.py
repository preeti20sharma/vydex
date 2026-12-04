"""WebSocket routes (Django Channels), each with its own Origin check.

* ``ws/notifications/`` and the moderator socket use the session cookie, so only the app's own
  hosts (``ALLOWED_HOSTS``) may open them.
* The viewer chat authenticates with a token from the playback session, not a cookie, and is
  opened by the player, which runs on ``PLAYER_URL``; that origin (plus
  ``LIVE_CHAT_ALLOWED_ORIGINS``) is accepted as well.
"""

from typing import Any

from channels.security.websocket import AllowedHostsOriginValidator, OriginValidator
from django.conf import settings
from django.urls import path

from apps.core.consumers import NotificationsConsumer
from apps.live.consumers import ModeratorChatConsumer, ViewerChatConsumer


def chat_origins() -> list[str]:
    player_origin = "/".join(str(settings.PLAYER_URL).split("/")[:3])
    return [
        *settings.ALLOWED_HOSTS,
        player_origin,
        *getattr(settings, "LIVE_CHAT_ALLOWED_ORIGINS", []),
    ]


def own_hosts(app: Any) -> Any:
    return AllowedHostsOriginValidator(app)


websocket_urlpatterns = [
    # Per-user and per-org events: upload/processing progress, live status and health, usage.
    path("ws/notifications/", own_hosts(NotificationsConsumer.as_asgi())),
    # Live chat and polls: viewers (token) and the dashboard's moderation socket (cookie).
    path(
        "ws/live/<str:stream_id>/chat",
        OriginValidator(ViewerChatConsumer.as_asgi(), chat_origins()),
    ),
    path("ws/live/<str:stream_id>/moderate/", own_hosts(ModeratorChatConsumer.as_asgi())),
]
