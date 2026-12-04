"""Internal endpoints MediaMTX and the live transcoder call. Never routed by the public edge (nginx
answers 404 for ``/internal/``); each request must carry ``LIVE_HOOK_SECRET`` as the
``X-Live-Hook-Secret`` header or a ``secret`` query parameter (MediaMTX's auth hook URL can't add
headers). With no secret configured every call is refused.

``POST /internal/live/auth``       MediaMTX ``authHTTPAddress``: 2xx allows, anything else refuses
``POST /internal/live/ready``      the transcoder, once MediaMTX has the stream (``runOnReady``):
                                   ``{path, sourceId, sourceType, source}`` -> the job
``POST /internal/live/not-ready``  ``runOnNotReady`` (curl): ``{path, sourceId}``
``POST /internal/live/stats``      the transcoder, every few seconds: ``{path, fps, speed}``
"""

from __future__ import annotations

import hmac
import json
from typing import Any

from django.conf import settings
from django.http import HttpRequest, JsonResponse
from django.urls import path
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_POST

from . import services

NO_STORE = {"Cache-Control": "no-store"}


def _error(code: str, status: int) -> JsonResponse:
    return JsonResponse({"code": code}, status=status, headers=NO_STORE)


def _authorized(request: HttpRequest) -> bool:
    secret = str(getattr(settings, "LIVE_HOOK_SECRET", "") or "")
    given = request.headers.get("X-Live-Hook-Secret") or request.GET.get("secret") or ""
    return bool(secret) and hmac.compare_digest(secret.encode(), given.encode())


def _body(request: HttpRequest) -> dict[str, Any] | None:
    if len(request.body) > 64 * 1024:
        return None
    try:
        data = json.loads(request.body or b"{}")
    except (ValueError, UnicodeDecodeError):
        return None
    return data if isinstance(data, dict) else None


@csrf_exempt
@require_POST
def auth(request: HttpRequest) -> JsonResponse:
    if not _authorized(request):
        return _error("hook_unauthorized", 401)
    body = _body(request)
    if body is None:
        return _error("invalid_request", 400)
    allowed, reason = services.authorize(body)
    if not allowed:
        return _error(reason, 403)
    return JsonResponse({"ok": True}, headers=NO_STORE)


@csrf_exempt
@require_POST
def ready(request: HttpRequest) -> JsonResponse:
    if not _authorized(request):
        return _error("hook_unauthorized", 401)
    body = _body(request)
    if body is None:
        return _error("invalid_request", 400)
    source = body.get("source")
    try:
        job = services.on_ready(
            str(body.get("path") or ""),
            str(body.get("sourceId") or ""),
            str(body.get("sourceType") or ""),
            source if isinstance(source, dict) else None,
        )
    except services.HookError as exc:
        return _error(exc.code, exc.status)
    return JsonResponse(job, headers=NO_STORE)


@csrf_exempt
@require_POST
def not_ready(request: HttpRequest) -> JsonResponse:
    if not _authorized(request):
        return _error("hook_unauthorized", 401)
    body = _body(request)
    if body is None:
        return _error("invalid_request", 400)
    ended = services.on_not_ready(str(body.get("path") or ""), str(body.get("sourceId") or ""))
    return JsonResponse({"ended": ended}, headers=NO_STORE)


@csrf_exempt
@require_POST
def stats(request: HttpRequest) -> JsonResponse:
    if not _authorized(request):
        return _error("hook_unauthorized", 401)
    body = _body(request)
    if body is None:
        return _error("invalid_request", 400)
    known = services.transcoder_stats(str(body.get("path") or ""), body)
    return JsonResponse({"ok": known}, status=200 if known else 404, headers=NO_STORE)


urlpatterns = [
    path("auth", auth, name="live-hook-auth"),
    path("ready", ready, name="live-hook-ready"),
    path("not-ready", not_ready, name="live-hook-not-ready"),
    path("stats", stats, name="live-hook-stats"),
]
