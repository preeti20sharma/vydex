"""Dashboard routes for playback settings (mounted under /api/app/)."""

from django.urls import path

from . import views

urlpatterns = [
    path("player-profiles/", views.PlayerProfilesView.as_view(), name="player-profiles"),
    path("player-profiles/defaults/", views.PlayerDefaultsView.as_view(), name="player-defaults"),
    path("player-profiles/<int:pk>/", views.PlayerProfileView.as_view(), name="player-profile"),
    path(
        "watermark-templates/",
        views.WatermarkTemplatesView.as_view(),
        name="watermark-templates",
    ),
    path(
        "watermark-templates/<int:pk>/",
        views.WatermarkTemplateView.as_view(),
        name="watermark-template",
    ),
    path("embeds/<int:pk>/", views.QuickEmbedView.as_view(), name="embed"),
    path("videos/<str:video_id>/embeds/", views.QuickEmbedsView.as_view(), name="video-embeds"),
    path(
        "videos/<str:video_id>/preview-otp/",
        views.PreviewOtpView.as_view(),
        name="video-preview-otp",
    ),
    path("videos/<str:video_id>/chapters/", views.ChaptersView.as_view(), name="video-chapters"),
    path("videos/<str:video_id>/subtitles/", views.SubtitlesView.as_view(), name="video-subtitles"),
    path(
        "videos/<str:video_id>/subtitles/generate/",
        views.GenerateSubtitleView.as_view(),
        name="video-subtitles-generate",
    ),
    path(
        "videos/<str:video_id>/subtitles/<int:pk>/",
        views.SubtitleView.as_view(),
        name="video-subtitle",
    ),
]

# Public routes, included by config/urls_public_v1.py.
public_urlpatterns = [
    path("videos/<str:video_id>/otp", views.OtpView.as_view(), name="video-otp"),
    path("playback/session", views.PlaybackSessionView.as_view(), name="playback-session"),
    path("playback/media/<str:token>/<path:path>", views.media, name="playback-media"),
    path(
        "playback/captions/<str:token>/<int:subtitle_id>.vtt",
        views.caption_file,
        name="playback-captions",
    ),
]
