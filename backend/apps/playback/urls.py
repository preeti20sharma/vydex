"""Dashboard routes under /api/app/. The public and player routes are in config.urls_public_v1."""

from django.urls import path

from . import views

urlpatterns = [
    path("videos/<str:video_id>/preview/", views.PreviewView.as_view(), name="video-preview"),
    path("videos/<str:video_id>/embeds/", views.QuickEmbedsView.as_view(), name="video-embeds"),
    path(
        "videos/<str:video_id>/embeds/<int:pk>/",
        views.QuickEmbedView.as_view(),
        name="video-embed",
    ),
]
