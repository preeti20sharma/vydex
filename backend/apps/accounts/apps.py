from django.apps import AppConfig


class AccountsConfig(AppConfig):
    """Users, organizations, memberships, invites, 2FA."""

    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.accounts"
    label = "accounts"
    verbose_name = "Accounts"

    def ready(self) -> None:
        from . import signals  # noqa: F401  (connects allauth signals)
