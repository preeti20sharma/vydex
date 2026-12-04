"""OpenAPI settings for the public API document (``openapi-public.yml``, ``/v1/openapi.json``).

``schema.yml`` (every endpoint, for the typed dashboard client) uses ``SPECTACULAR_SETTINGS``.
The public document keeps only the customer-facing ``/v1/`` endpoints and adds the guide text the
docs site renders. Regenerate both with::

    python manage.py spectacular --settings=config.settings.test --validate --file schema.yml
    python manage.py spectacular --settings=config.settings.test --validate \
        --custom-settings config.openapi.PUBLIC_SCHEMA_SETTINGS --file openapi-public.yml
"""

from __future__ import annotations

from typing import Any

from config.brand import BRAND, BRAND_NAME

# Player-facing endpoints: called by the embedded player, not by customers' servers.
_PRIVATE_PREFIXES = ("/v1/playback/", "/v1/openapi")

DESCRIPTION = f"""
The {BRAND_NAME} REST API manages your video library, mints playback OTPs, and configures
security policies and webhooks. Call it from your server, never from a browser.

## Authentication

Send an API key in the `Authorization` header:

```
Authorization: Apisecret vsk_1a2b3c4d5e6f_...
```

Create keys in the dashboard under **Developers**. A key is shown once and belongs to one
organization: it can never see another organization's videos (they answer 404). Each key has a
level, and each level includes the ones before it:

| Level | Can |
| --- | --- |
| `viewer` | read videos, folders, tags, files, params, policies, webhooks and analytics |
| `otpCreator` | also mint playback OTPs |
| `uploader` | also upload and import videos |
| `editor` | also edit and delete videos, folders, files, policies and webhooks |

## Rate limits

Each key has a token bucket per scope: by default 120 requests at once, refilled at 600 a
minute (OTPs have their own bucket: 1,000 at once, 6,000 a minute). Every response carries
`X-RateLimit-Limit` (bucket size), `X-RateLimit-Remaining` and `X-RateLimit-Reset` (seconds
until the bucket is full). Over the limit you get `429` with `Retry-After` in seconds.

## Idempotency

`PUT /videos`, `PUT /videos/importUrl`, `POST /videos/{{id}}/files`, `POST /folders`,
`POST /policy` and `POST /hooks` accept an `Idempotency-Key` header (up to 255 characters, a
UUID works). A retry with the same key within 24 hours returns the first response with
`Idempotent-Replayed: true` instead of creating a second object. The same key with a different
body or path answers `422 idempotency_mismatch`; while the first request is still running,
`409 idempotency_in_progress`. Server errors (5xx) are not stored, so you can retry them.

## Errors

Every error is JSON with a stable `code` and a readable `message`; validation errors add
`details` per field:

```json
{{"code": "video_not_found", "message": "No video with this id."}}
```

## Analytics

`GET /analytics/videos/{{id}}` and `GET /analytics/users/{{userId}}` report views, watch time,
completion and estimated bandwidth for a date range (`start`, `end`, UTC days). `userId` is the
value you pass when minting OTPs, so pass a stable id per viewer to get per-viewer reports.

## Webhooks

Register endpoints with `POST /hooks`. Each delivery is a JSON `POST`:

```json
{{"hookId": 7, "event": "video:ready", "time": 1767225600, "payload": {{"id": "...", "title": "..."}}}}
```

Video events carry the same video object as `GET /videos/{{id}}`. Deliveries are signed with the
[Standard Webhooks](https://www.standardwebhooks.com) scheme: verify `webhook-signature`
(`v1,` + base64 HMAC-SHA256 of `{{webhook-id}}.{{webhook-timestamp}}.{{body}}`, keyed with the
base64-decoded secret after `whsec_`), reject timestamps more than 5 minutes old, and drop
repeated `webhook-id`s. Answer 2xx within 10 seconds; failures are retried with exponential
backoff for 24 hours. Events: `video:uploaded`, `video:processing`, `video:ready`,
`video:error`, `video:updated`, `video:deleted`, `poster:uploaded`, `caption:uploaded`,
`caption:generated`, `live:started`, `live:ended`, `live:recording_ready`, `security:blocked`.
`security:blocked` carries `{{kind: "session" | "entity", reason, rule, userId, ip, country,
videoId, entity}}`: a playback refused by a piracy rule, or a userId or IP that was blocked.
""".strip()


def public_only(endpoints: list[Any], **kwargs: Any) -> list[Any]:
    """Preprocessing hook: keep the customer-facing ``/v1/`` endpoints."""
    return [
        e
        for e in endpoints
        if e[0].startswith("/v1/") and e[0] != "/v1/" and not e[0].startswith(_PRIVATE_PREFIXES)
    ]


PUBLIC_SCHEMA_SETTINGS: dict[str, Any] = {
    "TITLE": f"{BRAND_NAME} public API",
    "DESCRIPTION": DESCRIPTION,
    "VERSION": "1.0.0",
    "SERVERS": [{"url": f"https://api.{BRAND['domain']}", "description": "Production"}],
    "PREPROCESSING_HOOKS": ["config.openapi.public_only"],
    "SCHEMA_PATH_PREFIX": r"/v1",
    "TAGS": [
        {"name": "Videos", "description": "Upload, import, list, edit and trash videos."},
        {"name": "Files", "description": "Posters and caption tracks of a video."},
        {"name": "Folders", "description": "Organize videos in nested folders."},
        {"name": "Playback", "description": "Mint OTPs that let one viewer play one video."},
        {"name": "Policies", "description": "Reusable OTP rules, referenced as `policyId`."},
        {"name": "Webhooks", "description": "Signed event notifications to your server."},
        {"name": "Analytics", "description": "Views and watch time per video and per viewer."},
        {
            "name": "Live",
            "description": "Live streams: RTMP or SRT ingest, encrypted HLS, DVR, chat, recordings.",
        },
    ],
}
