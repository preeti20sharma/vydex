"""Import a video from a public URL into the source bucket.

The fetch runs on a worker, so it must not become a way to reach internal services (SSRF):
  * only http and https, on the default ports or any port above 1023;
  * every address the host resolves to must be public, and the address actually connected to is
    checked again (so DNS rebinding between the check and the connection does not help);
  * redirects are followed by hand (at most 5), each one checked the same way;
  * the download stops at the organization's remaining storage or ``MAX_UPLOAD_BYTES``.

``IMPORT_ALLOW_PRIVATE_NETWORKS`` turns the address check off for local development only.
"""

from __future__ import annotations

import http.client
import ipaddress
import socket
import ssl
from typing import Any
from urllib.parse import urljoin, urlsplit

from django.conf import settings

from workers.base import TransientError

from . import storage
from .models import Video
from .pipeline import SourceError

MAX_REDIRECTS = 5
TIMEOUT = 30
CHUNK = 8 * 1024 * 1024


class ImportRefused(SourceError):
    code = "import_refused"


def is_public_ip(ip: str) -> bool:
    """True for globally routable unicast addresses (also used for webhook URLs)."""
    addr = ipaddress.ip_address(ip)
    if isinstance(addr, ipaddress.IPv6Address) and addr.ipv4_mapped:
        addr = addr.ipv4_mapped
    return addr.is_global and not addr.is_multicast


def validate_url(url: str) -> tuple[str, str, int, str]:
    """``(scheme, host, port, path?query)`` for an importable URL, or ``ImportRefused``."""
    parts = urlsplit(url)
    if parts.scheme not in {"http", "https"} or not parts.hostname:
        raise ImportRefused("Only http and https links can be imported.")
    if parts.username or parts.password:
        raise ImportRefused("Links with a user name or password cannot be imported.")
    try:
        port = parts.port or (443 if parts.scheme == "https" else 80)
    except ValueError as exc:
        raise ImportRefused("This link has an invalid port.") from exc
    if port not in {80, 443} and port < 1024:
        raise ImportRefused("This link uses a port that cannot be imported from.")
    host = parts.hostname
    if not settings.IMPORT_ALLOW_PRIVATE_NETWORKS:
        try:
            infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
        except socket.gaierror as exc:
            raise ImportRefused(f"Could not find the server {host}.") from exc
        if not infos or not all(is_public_ip(str(info[4][0])) for info in infos):
            raise ImportRefused("This link points to a private network address.")
    path = parts.path or "/"
    if parts.query:
        path += f"?{parts.query}"
    return parts.scheme, host, port, path


def _connect(scheme: str, host: str, port: int) -> http.client.HTTPConnection:
    conn: http.client.HTTPConnection
    if scheme == "https":
        conn = http.client.HTTPSConnection(
            host, port, timeout=TIMEOUT, context=ssl.create_default_context()
        )
    else:
        conn = http.client.HTTPConnection(host, port, timeout=TIMEOUT)
    conn.connect()
    if not settings.IMPORT_ALLOW_PRIVATE_NETWORKS:
        peer = conn.sock.getpeername()[0] if conn.sock else ""
        if not peer or not is_public_ip(peer):
            conn.close()
            raise ImportRefused("This link points to a private network address.")
    return conn


def open_url(url: str) -> tuple[http.client.HTTPConnection, http.client.HTTPResponse]:
    for _ in range(MAX_REDIRECTS + 1):
        scheme, host, port, path = validate_url(url)
        conn = _connect(scheme, host, port)
        conn.request("GET", path, headers={"User-Agent": f"{settings.BRAND_NAME}-importer/1"})
        response = conn.getresponse()
        if response.status in {301, 302, 303, 307, 308}:
            location = response.getheader("Location")
            conn.close()
            if not location:
                raise ImportRefused("The link redirected without a destination.")
            url = urljoin(url, location)
            continue
        if response.status >= 500:
            conn.close()
            raise TransientError(f"The server answered {response.status}.")
        if response.status != 200:
            conn.close()
            raise ImportRefused(f"The server answered {response.status} for this link.")
        return conn, response
    raise ImportRefused("The link redirected too many times.")


class _Capped:
    """File-like wrapper that refuses to read past ``limit`` bytes."""

    def __init__(self, raw: Any, limit: int) -> None:
        self.raw = raw
        self.limit = limit
        self.read_bytes = 0

    def read(self, size: int = -1) -> bytes:
        chunk: bytes = self.raw.read(CHUNK if size is None or size < 0 else size)
        self.read_bytes += len(chunk)
        if self.read_bytes > self.limit:
            raise ImportRefused("This file is larger than your remaining storage allows.")
        return chunk


def fetch_into_source(video: Video) -> int:
    """Stream ``video.source_url`` to ``video.source_key``; returns the size in bytes."""
    from .services import remaining_storage

    limit = min(settings.MAX_UPLOAD_BYTES, remaining_storage(video.organization))
    conn, response = open_url(video.source_url)
    try:
        declared = response.getheader("Content-Length")
        if declared and declared.isdigit() and int(declared) > limit:
            raise ImportRefused("This file is larger than your remaining storage allows.")
        body = _Capped(response, limit)
        storage.client().upload_fileobj(
            body,
            storage.source_bucket(),
            video.source_key,
            ExtraArgs={"ContentType": response.getheader("Content-Type") or "video/mp4"},
        )
    except (TimeoutError, ConnectionError, http.client.HTTPException) as exc:
        raise TransientError(f"Download interrupted: {exc}") from exc
    finally:
        conn.close()
    head = storage.head(storage.source_bucket(), video.source_key)
    return int(head["ContentLength"]) if head else body.read_bytes
