"""URL conf for the public API host (api.<domain>): only /v1/ and health checks."""

from django.urls import include, path

from apps.core.views import healthz, readyz

urlpatterns = [
    path("healthz", healthz, name="healthz"),
    path("readyz", readyz, name="readyz"),
    path("v1/", include("config.urls_public_v1")),
]
