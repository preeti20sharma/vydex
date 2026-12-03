from django.urls import path

from apps.developers import views

urlpatterns = [
    path("developers/keys/", views.ApiKeysView.as_view(), name="api-keys"),
    path("developers/keys/<int:pk>/", views.ApiKeyView.as_view(), name="api-key"),
]
