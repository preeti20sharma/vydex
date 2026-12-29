"""Public REST API v1 routes (``Authorization: Apisecret <key>``).

The ``playback/`` routes are called by the player, not by customers: the OTP or the session token
authorizes them. Endpoints are added per phase: OTP and playback (5), videos, webhooks and policies
(6), analytics (7), live (8).
"""

from django.urls import path

from apps.core.views import public_api_root
from apps.playback import views as playback

app_name = "v1"

urlpatterns = [
    path("", public_api_root, name="root"),
    path("videos/<str:video_id>/otp", playback.OtpView.as_view(), name="video-otp"),
    path("playback/session", playback.SessionView.as_view(), name="playback-session"),
    path("playback/media/<str:token>/<path:path>", playback.media, name="playback-media"),
    path(
        "playback/captions/<str:token>/<int:pk>.vtt",
        playback.captions_vtt,
        name="playback-captions",
    ),
]
