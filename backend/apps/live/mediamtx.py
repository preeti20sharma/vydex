"""MediaMTX control API (``MEDIAMTX_API_URL``, v3), used for health and to kick a publisher.

The API port (9997) must only be reachable from the backend's private network: MediaMTX is
configured to skip authentication for it (``authHTTPExclude: action: api``).
"""

from __future__ import annotations

from typing import Any
from urllib.parse import quote

import requests
import structlog
from django.conf import settings

log = structlog.get_logger(__name__)

TIMEOUT = 5
KICK_PATHS = {"rtmpConn": "rtmpconns", "rtmpsConn": "rtmpsconns", "srtConn": "srtconns"}


class MediaMtxError(Exception):
    pass


def _url(path: str) -> str:
    return f"{str(settings.MEDIAMTX_API_URL).rstrip('/')}{path}"


def _get(path: str) -> Any:
    try:
        response = requests.get(_url(path), timeout=TIMEOUT)
    except requests.RequestException as exc:
        raise MediaMtxError(f"MediaMTX is not reachable: {exc}") from exc
    if response.status_code == 404:
        return None
    if response.status_code >= 400:
        raise MediaMtxError(f"MediaMTX answered {response.status_code} for {path}")
    return response.json()


def list_paths() -> list[dict[str, Any]]:
    """Every path with a publisher or readers. Pages through the API's results."""
    items: list[dict[str, Any]] = []
    page = 0
    while True:
        data = _get(f"/v3/paths/list?itemsPerPage=200&page={page}") or {}
        items.extend(i for i in data.get("items") or [] if isinstance(i, dict))
        page += 1
        if page >= int(data.get("pageCount") or 1) or page > 50:
            return items


def get_path(name: str) -> dict[str, Any] | None:
    data = _get(f"/v3/paths/get/{quote(name, safe='/')}")
    return data if isinstance(data, dict) else None


def kick(source_type: str, source_id: str) -> bool:
    """Disconnect a publisher. False when MediaMTX does not know the connection any more."""
    kind = KICK_PATHS.get(source_type)
    if not kind or not source_id:
        return False
    try:
        response = requests.post(
            _url(f"/v3/{kind}/kick/{quote(source_id, safe='')}"), timeout=TIMEOUT
        )
    except requests.RequestException as exc:
        raise MediaMtxError(f"MediaMTX is not reachable: {exc}") from exc
    if response.status_code == 404:
        return False
    if response.status_code >= 400:
        raise MediaMtxError(f"MediaMTX answered {response.status_code} to the kick")
    return True


def kick_path(name: str) -> bool:
    """Disconnect whoever publishes ``name`` (looked up through the path's source)."""
    path = get_path(name)
    source = (path or {}).get("source") or {}
    return kick(str(source.get("type") or ""), str(source.get("id") or ""))
