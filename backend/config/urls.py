"""Main URL conf: dashboard API, auth, admin, OpenAPI docs, health checks.

The public API also lives under /v1/ here for local development; in production it is served at
the root of ``PUBLIC_API_HOST`` (see ``apps.core.middleware.PublicApiHostMiddleware``).
"""

from django.conf import settings
from django.contrib import admin
from django.urls import include, path
from drf_spectacular.views import (
    SpectacularAPIView,
    SpectacularRedocView,
    SpectacularSwaggerSplitView,
)

from apps.core.views import healthz, readyz

dashboard_api = [
    path("", include("apps.accounts.urls")),
    path("", include("apps.videos.urls")),
    path("", include("apps.playback.urls")),
    path("", include("apps.developers.urls")),
]

urlpatterns = [
    path("healthz", healthz, name="healthz"),
    path("readyz", readyz, name="readyz"),
    path("admin/", admin.site.urls),
    path("api/app/", include((dashboard_api, "app"), namespace="app")),
    # allauth: headless JSON API for the dashboard SPA, plus the OAuth provider callbacks.
    path("api/auth/", include("allauth.headless.urls")),
    path("api/auth/accounts/", include("allauth.urls")),
    path("v1/", include("config.urls_public_v1")),
    path("api/site/", include("apps.support.urls")),
    path("api/schema/", SpectacularAPIView.as_view(), name="schema"),
    path(
        "api/docs/",
        SpectacularSwaggerSplitView.as_view(url_name="schema"),
        name="swagger-ui",
    ),
    path("api/redoc/", SpectacularRedocView.as_view(url_name="schema"), name="redoc"),
]

if settings.DEBUG:
    # Single-process development (config.settings.local). Production runs the license service alone.
    urlpatterns += [path("license/v1/", include("apps.license.urls"))]
