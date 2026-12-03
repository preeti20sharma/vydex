from django.apps import AppConfig


class CoreConfig(AppConfig):
    """Shared models, tenancy, permissions."""

    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.core"
    label = "core"
    verbose_name = "Core"
