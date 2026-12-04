from django.apps import AppConfig


class LiveConfig(AppConfig):
    """Live streams, sessions, chat, polls, quizzes."""

    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.live"
    label = "live"
    verbose_name = "Live"

    def ready(self) -> None:
        from . import checks  # noqa: F401  (registers system checks)
        from .receivers import connect

        connect()  # a recording's video ready or failed -> its broadcast, live:recording_ready
