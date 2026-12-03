import pytest
from django.test import Client, override_settings

pytestmark = pytest.mark.django_db


@override_settings(ROOT_URLCONF="config.urls_license", PUBLIC_API_URLCONF="config.urls_license")
def test_license_service_exposes_only_health_and_license_routes(client: Client) -> None:
    assert client.get("/healthz").status_code == 200
    assert client.get("/readyz").status_code == 200
    # Nothing from the main app is reachable on the license host.
    assert client.get("/admin/").status_code == 404
    assert client.get("/api/app/me/").status_code == 404
    assert client.get("/api/schema/").status_code == 404
