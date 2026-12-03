from django.apps import AppConfig


class VideosConfig(AppConfig):
    """Folders, videos, renditions, files, tags, chapters, subtitles."""

    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.videos"
    label = "videos"
    verbose_name = "Videos"
