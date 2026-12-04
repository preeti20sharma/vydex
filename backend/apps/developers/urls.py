from django.urls import path

from apps.developers import public_views, views

urlpatterns = [
    path("developers/keys/", views.ApiKeysView.as_view(), name="api-keys"),
    path("developers/keys/<int:pk>/", views.ApiKeyView.as_view(), name="api-key"),
    path("developers/usage/", views.ApiUsageView.as_view(), name="api-usage"),
    path("developers/webhook-events/", views.WebhookEventsView.as_view(), name="webhook-events"),
    path("developers/webhooks/", views.WebhooksView.as_view(), name="webhooks"),
    path("developers/webhooks/<int:pk>/", views.WebhookView.as_view(), name="webhook"),
    path(
        "developers/webhooks/<int:pk>/rotate-secret/",
        views.RotateWebhookSecretView.as_view(),
        name="webhook-rotate-secret",
    ),
    path(
        "developers/webhooks/<int:pk>/test/", views.TestWebhookView.as_view(), name="webhook-test"
    ),
    path(
        "developers/webhook-deliveries/",
        views.WebhookDeliveriesView.as_view(),
        name="webhook-deliveries",
    ),
    path(
        "developers/webhook-deliveries/<int:pk>/",
        views.WebhookDeliveryView.as_view(),
        name="webhook-delivery",
    ),
    path(
        "developers/webhook-deliveries/<int:pk>/retry/",
        views.RetryDeliveryView.as_view(),
        name="webhook-delivery-retry",
    ),
    path(
        "developers/webhook-deliveries/<int:pk>/replay/",
        views.ReplayDeliveryView.as_view(),
        name="webhook-delivery-replay",
    ),
]

# Public routes, included by config/urls_public_v1.py.
public_urlpatterns = [
    path("hooks", public_views.HooksView.as_view(), name="hooks"),
]
