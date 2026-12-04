from typing import Any
from unittest.mock import patch

import pytest
from django.test import Client

pytestmark = pytest.mark.django_db


def test_healthz_is_ok(client: Client) -> None:
    response = client.get("/healthz")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}
    assert response["X-Request-ID"]


def test_request_id_is_echoed(client: Client) -> None:
    response = client.get("/healthz", HTTP_X_REQUEST_ID="abc123")
    assert response["X-Request-ID"] == "abc123"


def test_readyz_checks_database_and_cache(client: Client) -> None:
    response = client.get("/readyz")
    assert response.status_code == 200
    assert response.json()["checks"] == {"database": "ok", "cache": "ok"}


def test_readyz_reports_degraded_cache(client: Client) -> None:
    with patch("apps.core.views.cache.set", side_effect=ConnectionError("redis down")):
        response = client.get("/readyz")
    assert response.status_code == 503
    assert response.json()["status"] == "degraded"
    assert response.json()["checks"]["cache"] == "error: ConnectionError"


def test_openapi_schema_renders(client: Client) -> None:
    response = client.get("/api/schema/", HTTP_ACCEPT="application/vnd.oai.openapi+json")
    assert response.status_code == 200
    schema = response.json()
    assert schema["info"]["title"] == "Vaultstream API"
    assert "/api/app/me/" in schema["paths"]
    assert "/v1/" in schema["paths"]


def test_swagger_and_redoc_pages(client: Client) -> None:
    assert client.get("/api/docs/").status_code == 200
    assert client.get("/api/redoc/").status_code == 200


def test_security_headers(client: Client) -> None:
    response = client.get("/healthz")
    assert response["X-Frame-Options"] == "DENY"
    assert response["X-Content-Type-Options"] == "nosniff"
    assert "frame-ancestors 'none'" in response["Content-Security-Policy"]


SCHEMA_FILES = {
    "schema.yml": None,
    "openapi-public.yml": "config.openapi.PUBLIC_SCHEMA_SETTINGS",
}


@pytest.mark.parametrize(("name", "custom_settings"), list(SCHEMA_FILES.items()))
def test_committed_schemas_are_current(
    name: str, custom_settings: str | None, tmp_path: Any
) -> None:
    """Regenerate with the commands in config/openapi.py when this fails."""
    from django.conf import settings
    from django.core.management import call_command

    out = tmp_path / name
    options: dict[str, Any] = {"file": str(out), "validate": True}
    if custom_settings:
        options["custom_settings"] = custom_settings
    call_command("spectacular", **options)
    committed = (settings.BASE_DIR / name).read_text(encoding="utf-8").replace("\r\n", "\n")
    generated = out.read_text(encoding="utf-8").replace("\r\n", "\n")
    assert generated == committed, f"{name} is stale: regenerate it (see config/openapi.py)"


def test_public_openapi_document(client: Client) -> None:
    response = client.get("/v1/openapi.json")
    assert response.status_code == 200
    schema = response.json()
    assert schema["info"]["title"] == "Vaultstream public API"
    paths = set(schema["paths"])
    assert "/v1/videos" in paths
    assert "/v1/hooks" in paths
    assert "/v1/policy" in paths
    assert all(p.startswith("/v1/") for p in paths)
    assert not [p for p in paths if p.startswith("/v1/playback/")]
    assert "Apisecret" in schema["components"]["securitySchemes"]
