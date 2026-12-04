from django.apps import AppConfig


class BillingConfig(AppConfig):
    """Plans, subscriptions, usage, invoices, payments."""

    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.billing"
    label = "billing"
    verbose_name = "Billing"

    def ready(self) -> None:
        from . import checks  # noqa: F401  (registers system checks)
