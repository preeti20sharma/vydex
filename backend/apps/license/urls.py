"""License service routes (mounted at ``/v1/`` on the license host, and at ``/license/v1/`` on the
API for single-process local development)."""

from django.urls import path

from . import views

app_name = "license"

urlpatterns = [
    path("keys/<str:kid>", views.hls_key, name="hls-key"),
    path("clearkey", views.clearkey, name="clearkey"),
    path("widevine", views.widevine, name="widevine"),
    path("playready", views.playready, name="playready"),
    path("fairplay", views.fairplay, name="fairplay"),
    path("fairplay/certificate", views.fairplay_certificate, name="fairplay-certificate"),
]
