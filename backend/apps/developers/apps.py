from django.apps import AppConfig


class DevelopersConfig(AppConfig):
    """API keys, webhooks, deliveries."""

    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.developers"
    label = "developers"
    verbose_name = "Developers"

    def ready(self) -> None:
        # Registers the Apisecret scheme with drf-spectacular.
        from apps.developers import authentication  # noqa: F401
