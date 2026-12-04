"""Public REST API v1 routes (``Authorization: Apisecret <key>``).

Videos, folders, files, policies, webhooks and OTPs (phases 5 and 6), analytics and the player's
heartbeat (7), live streams (8). ``/v1/openapi.json`` serves the public OpenAPI document.
"""

from django.urls import path
from drf_spectacular.views import SpectacularJSONAPIView
from rest_framework.permissions import AllowAny

from apps.analytics.urls import public_urlpatterns as analytics
from apps.core.views import public_api_root
from apps.developers.urls import public_urlpatterns as developers
from apps.live.urls import public_urlpatterns as live
from apps.playback.urls import public_urlpatterns as playback
from apps.videos.urls import public_urlpatterns as videos
from config.openapi import PUBLIC_SCHEMA_SETTINGS

app_name = "v1"

urlpatterns = [
    path("", public_api_root, name="root"),
    path(
        "openapi.json",
        SpectacularJSONAPIView.as_view(
            custom_settings=PUBLIC_SCHEMA_SETTINGS,
            authentication_classes=[],
            permission_classes=[AllowAny],
        ),
        name="openapi",
    ),
    *videos,
    *playback,
    *developers,
    *analytics,
    *live,
]
