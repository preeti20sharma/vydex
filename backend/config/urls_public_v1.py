"""Public REST API v1 routes (``Authorization: Apisecret <key>``).

Endpoints are added per phase: videos and folders (4), OTP (5), keys, webhooks and policies (6),
analytics (7), live (8).
"""

from django.urls import path

from apps.core.views import public_api_root
from apps.playback.urls import public_urlpatterns as playback

app_name = "v1"

urlpatterns = [
    path("", public_api_root, name="root"),
    *playback,
]
