"""WebSocket routes (Django Channels)."""

from django.urls import path

from apps.core.consumers import NotificationsConsumer

websocket_urlpatterns = [
    # Per-user and per-org events: upload/processing progress, What's New, usage warnings.
    path("ws/notifications/", NotificationsConsumer.as_asgi()),
    # Live chat and polls are added in phase 8: ws/live/<stream_id>/
]
