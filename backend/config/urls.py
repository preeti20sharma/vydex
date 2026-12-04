"""Main URL conf: dashboard API, auth, admin, OpenAPI docs, health checks, internal live hooks.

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

from apps.billing.views import WebhookView as BillingWebhookView
from apps.core.views import healthz, readyz

dashboard_api = [
    path("", include("apps.accounts.urls")),
    path("", include("apps.videos.urls")),
    path("", include("apps.playback.urls")),
    path("", include("apps.developers.urls")),
    path("", include("apps.analytics.urls")),
    path("live/", include("apps.live.urls")),
    path("", include("apps.billing.urls")),
    path("", include("apps.support.dashboard_urls")),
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
    # MediaMTX and the live transcoder; never routed by the public edge (nginx answers 404).
    path("internal/live/", include("apps.live.hooks")),
    path("api/site/", include("apps.support.urls")),
    # Payment provider callbacks (none for the manual provider).
    path("api/billing/webhook/", BillingWebhookView.as_view(), name="billing-webhook"),
    path("api/schema/", SpectacularAPIView.as_view(), name="schema"),
    path(
        "api/docs/",
        SpectacularSwaggerSplitView.as_view(url_name="schema"),
        name="swagger-ui",
    ),
    path("api/redoc/", SpectacularRedocView.as_view(url_name="schema"), name="redoc"),
]

if settings.LICENSE_IN_API:  # local runs without the separate license service
    urlpatterns.append(path("license/v1/", include("apps.license.urls")))
