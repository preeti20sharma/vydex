"""CORS for the player: its origin may call the playback and license routes, and nothing else.

Kept out of ``CORS_ALLOWED_ORIGINS`` on purpose, since that list also opens the dashboard API.
"""

from __future__ import annotations

from typing import Any
from urllib.parse import urlsplit

from corsheaders.signals import check_request_enabled
from django.conf import settings
from django.dispatch import receiver
from django.http import HttpRequest

PLAYER_PATHS = ("/v1/playback/", "/license/v1/")


@receiver(check_request_enabled, dispatch_uid="playback.player_cors")
def allow_player(sender: Any, request: HttpRequest, **kwargs: Any) -> bool:
    player = urlsplit(str(settings.PLAYER_URL))
    return request.path.startswith(PLAYER_PATHS) and (
        request.headers.get("Origin") == f"{player.scheme}://{player.netloc}"
    )
