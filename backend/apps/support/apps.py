from django.apps import AppConfig


class SupportConfig(AppConfig):
    """Support tickets and messages from the public site's forms."""

    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.support"
    label = "support"
    verbose_name = "Support"

    def ready(self) -> None:
        from . import checks  # noqa: F401  (registers system checks)
