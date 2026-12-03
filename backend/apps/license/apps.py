from django.apps import AppConfig


class LicenseConfig(AppConfig):
    """Content keys and the license / multi-DRM proxy service."""

    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.license"
    label = "license"
    verbose_name = "License"

    def ready(self) -> None:
        from . import checks  # noqa: F401  (registers system checks)
