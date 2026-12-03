"""URL imports: SSRF guards, then streaming into the source bucket and processing."""

from __future__ import annotations

import socket
import threading
from collections.abc import Callable, Iterator
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

import pytest
from django.test import override_settings
from rest_framework.test import APIClient

from apps.accounts.models import Organization
from apps.videos.imports import ImportRefused, validate_url
from apps.videos.models import Video, VideoStatus

from .conftest import keys

pytestmark = pytest.mark.django_db
API = "/api/app/"
BODY = b"\x00\x00\x00\x18ftypmp42" + b"v" * 4000


def resolving_to(ip: str) -> Callable[..., Any]:
    def fake(host: str, port: int, *a: Any, **k: Any) -> list[Any]:
        return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", (ip, port))]

    return fake


@pytest.mark.parametrize(
    ("url", "ip"),
    [
        ("http://127.0.0.1/a.mp4", "127.0.0.1"),
        ("http://internal.example/a.mp4", "10.0.0.5"),
        ("http://metadata.example/latest", "169.254.169.254"),
        ("http://v6.example/a.mp4", "::ffff:192.168.1.2"),
    ],
)
def test_private_addresses_are_refused(monkeypatch: pytest.MonkeyPatch, url: str, ip: str) -> None:
    monkeypatch.setattr(socket, "getaddrinfo", resolving_to(ip))
    with pytest.raises(ImportRefused, match="private network"):
        validate_url(url)


@pytest.mark.parametrize(
    "url",
    ["ftp://example.com/a.mp4", "file:///etc/passwd", "http://user:pw@example.com/a.mp4",
     "http://example.com:22/a.mp4"],
)  # fmt: skip
def test_other_schemes_credentials_and_ports_are_refused(url: str) -> None:
    with pytest.raises(ImportRefused):
        validate_url(url)


def test_public_address_is_allowed(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(socket, "getaddrinfo", resolving_to("93.184.216.34"))
    assert validate_url("https://cdn.example.com:8443/v/a.mp4?sig=1") == (
        "https",
        "cdn.example.com",
        8443,
        "/v/a.mp4?sig=1",
    )


def test_import_endpoint_refuses_private_urls(owner_client: APIClient, plan: Organization) -> None:
    response = owner_client.post(f"{API}videos/import-url/", {"url": "http://127.0.0.1:8080/a.mp4"})
    assert response.status_code == 400
    assert response.json()["code"] == "import_refused"
    assert not Video.unscoped.exists()


class _Handler(BaseHTTPRequestHandler):
    def do_GET(self) -> None:
        if self.path == "/redirect":
            self.send_response(302)
            self.send_header("Location", "/files/lecture%201.mp4")
            self.end_headers()
            return
        self.send_response(200)
        self.send_header("Content-Type", "video/mp4")
        self.send_header("Content-Length", str(len(BODY)))
        self.end_headers()
        self.wfile.write(BODY)

    def log_message(self, *args: Any) -> None:
        pass


@pytest.fixture
def http_server() -> Iterator[str]:
    server = ThreadingHTTPServer(("127.0.0.1", 0), _Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    yield f"http://127.0.0.1:{server.server_port}"
    server.shutdown()


@override_settings(IMPORT_ALLOW_PRIVATE_NETWORKS=True)
def test_import_streams_into_storage_and_starts_processing(
    owner_client: APIClient,
    plan: Organization,
    s3: Any,
    http_server: str,
    django_capture_on_commit_callbacks: Callable[..., Any],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    probed: list[tuple[int, int]] = []
    monkeypatch.setattr("workers.media.probe.delay", lambda *a: probed.append(a))
    with django_capture_on_commit_callbacks(execute=True):
        response = owner_client.post(
            f"{API}videos/import-url/", {"url": f"{http_server}/redirect", "title": ""}
        )
    assert response.status_code == 201
    # The fetch ran (eagerly) after commit and queued probing in turn.
    video = Video.unscoped.get()
    assert video.title == "redirect"
    assert video.status == VideoStatus.QUEUED
    assert video.source_size == len(BODY)
    assert keys(s3, "test-source") == [video.source_key]
    assert probed == [(video.pk, 1)]


@override_settings(IMPORT_ALLOW_PRIVATE_NETWORKS=True, MAX_UPLOAD_BYTES=100)
def test_import_stops_at_the_size_limit(
    owner_client: APIClient,
    plan: Organization,
    s3: Any,
    http_server: str,
    django_capture_on_commit_callbacks: Callable[..., Any],
) -> None:
    with pytest.raises(ImportRefused), django_capture_on_commit_callbacks(execute=True):
        owner_client.post(f"{API}videos/import-url/", {"url": f"{http_server}/big.mp4"})
    video = Video.unscoped.get()
    assert video.status == VideoStatus.FAILED
    assert video.error_code == "import_refused"
    assert keys(s3, "test-source") == []
