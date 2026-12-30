"""Dashboard routes under /api/app/. The public and player routes are in config.urls_public_v1."""

from django.urls import path

from . import views

urlpatterns = [
    path("security/sites/", views.RegisteredSitesView.as_view(), name="registered-sites"),
    path("videos/<str:video_id>/preview/", views.PreviewView.as_view(), name="video-preview"),
    path("videos/<str:video_id>/embeds/", views.QuickEmbedsView.as_view(), name="video-embeds"),
    path(
        "videos/<str:video_id>/embeds/<int:pk>/",
        views.QuickEmbedView.as_view(),
        name="video-embed",
    ),
    path("videos/<str:video_id>/chapters/", views.ChaptersView.as_view(), name="video-chapters"),
    path("videos/<str:video_id>/subtitles/", views.SubtitlesView.as_view(), name="video-subtitles"),
    path(
        "videos/<str:video_id>/subtitles/<int:pk>/",
        views.SubtitleView.as_view(),
        name="video-subtitle",
    ),
]
