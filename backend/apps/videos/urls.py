from django.urls import path

from . import views

urlpatterns = [
    path("videos/", views.VideoListView.as_view(), name="videos"),
    path("videos/bulk/", views.BulkVideosView.as_view(), name="videos-bulk"),
    path("videos/swap-ids/", views.SwapIdsView.as_view(), name="videos-swap"),
    path("videos/import-url/", views.ImportUrlView.as_view(), name="videos-import-url"),
    path("videos/<str:video_id>/", views.VideoView.as_view(), name="video"),
    path("videos/<str:video_id>/restore/", views.RestoreVideoView.as_view(), name="video-restore"),
    path("videos/<str:video_id>/retry/", views.RetryVideoView.as_view(), name="video-retry"),
    path("videos/<str:video_id>/files/", views.VideoFilesView.as_view(), name="video-files"),
    path("videos/<str:video_id>/poster/", views.PosterView.as_view(), name="video-poster"),
    path("uploads/", views.UploadsView.as_view(), name="uploads"),
    path("uploads/<str:video_id>/", views.UploadView.as_view(), name="upload"),
    path("uploads/<str:video_id>/parts/", views.UploadPartsView.as_view(), name="upload-parts"),
    path(
        "uploads/<str:video_id>/complete/",
        views.CompleteUploadView.as_view(),
        name="upload-complete",
    ),
    path("folders/", views.FoldersView.as_view(), name="folders"),
    path("folders/<int:pk>/", views.FolderView.as_view(), name="folder"),
    path("tags/", views.TagsView.as_view(), name="tags"),
]
