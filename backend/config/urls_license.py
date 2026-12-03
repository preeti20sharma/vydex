"""URL conf for the standalone license service."""

from django.urls import include, path

from apps.core.views import healthz, readyz

urlpatterns = [
    path("healthz", healthz, name="healthz"),
    path("readyz", readyz, name="readyz"),
    path("v1/", include("apps.license.urls")),
]
