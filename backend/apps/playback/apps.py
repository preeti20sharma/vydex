from django.apps import AppConfig


class PlaybackConfig(AppConfig):
    """OTPs, playback sessions, watermark templates, policies, player profiles."""

    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.playback"
    label = "playback"
    verbose_name = "Playback"

    def ready(self) -> None:
        from . import cors  # noqa: F401  (lets the player's origin call the playback routes)
