from django.urls import path

from . import public_views, views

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
    path(
        "videos/<str:video_id>/original/",
        views.OriginalDownloadView.as_view(),
        name="video-original",
    ),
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

# Public routes, included by config/urls_public_v1.py. Literal paths come before {id}.
public_urlpatterns = [
    path("videos", public_views.VideosView.as_view(), name="videos"),
    path("videos/importUrl", public_views.ImportUrlView.as_view(), name="videos-import-url"),
    path("videos/tags", public_views.TagsView.as_view(), name="video-tags"),
    path("videos/<str:video_id>", public_views.VideoView.as_view(), name="video"),
    path(
        "videos/<str:video_id>/uploaded",
        public_views.UploadedView.as_view(),
        name="video-uploaded",
    ),
    path(
        "videos/<str:video_id>/chapters",
        public_views.ChaptersView.as_view(),
        name="video-chapters",
    ),
    path("videos/<str:video_id>/files", public_views.FilesView.as_view(), name="video-files"),
    path(
        "videos/<str:video_id>/files/<str:file_id>",
        public_views.FileView.as_view(),
        name="video-file",
    ),
    path("videos/<str:video_id>/params", public_views.ParamsView.as_view(), name="video-params"),
    path("folders", public_views.FoldersView.as_view(), name="folders"),
    path("folders/<int:folder_id>", public_views.FolderView.as_view(), name="folder"),
]
