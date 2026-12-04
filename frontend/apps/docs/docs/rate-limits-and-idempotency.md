---
slug: /rate-limits-and-idempotency
title: Rate limits and idempotency
sidebar_label: Rate limits and idempotency
---

# Rate limits and idempotency

## Rate limits

Each API key has a token bucket per scope. A request takes one token; the bucket refills at a
steady rate up to its size, so short bursts are fine as long as the average stays under the rate.

| Scope   | Covers                  | Bucket size | Refill         |
| ------- | ----------------------- | ----------- | -------------- |
| Default | Every other request     | 120         | 600 a minute   |
| OTP     | `POST /videos/{id}/otp` | 1,000       | 6,000 a minute |

OTPs have their own, larger bucket because you mint one per page view, and a burst of uploads or
edits should never stop your videos from playing.

Every response carries the state of the bucket it used:

| Header                  | Meaning                                |
| ----------------------- | -------------------------------------- |
| `X-RateLimit-Limit`     | The bucket size                        |
| `X-RateLimit-Remaining` | Whole requests left right now          |
| `X-RateLimit-Reset`     | Seconds until the bucket is full again |

Over the limit, the API answers `429` with the code `rate_limited` and a `Retry-After` header in
seconds. Wait that long before sending again. If you hit the limit often, spread the work out or
cache what you read: video details rarely change between page views.

```http
HTTP/1.1 429 Too Many Requests
Retry-After: 3
X-RateLimit-Limit: 120
X-RateLimit-Remaining: 0
X-RateLimit-Reset: 12
Content-Type: application/json

{"code": "rate_limited", "message": "..."}
```

The dashboard's **Developers** page charts each key's requests, errors and `429`s for the last 30
days.

## Idempotency

A network error can leave you unsure whether a request arrived. Retrying a `GET` is always safe,
but retrying a create could make a second video or webhook. Send an `Idempotency-Key` header
with any unique value up to 255 characters (a UUID works) and the API makes the retry safe.

These requests accept it:

- `PUT /videos` (create an upload)
- `PUT /videos/importUrl`
- `POST /videos/{id}/files`
- `POST /folders`
- `POST /policy`
- `POST /hooks`

```bash
curl -X POST "%API_URL%/v1/folders" \
  -H "Authorization: Apisecret $API_SECRET" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: 9b2d4c7e-61f0-4a8b-9d1e-0c3f5a7b8e90" \
  -d '{"name": "Course A"}'
```

What happens when the same key is sent again:

| Situation                                   | Answer                                                                |
| ------------------------------------------- | --------------------------------------------------------------------- |
| Same method, path and body, within 24 hours | The first response again, with the header `Idempotent-Replayed: true` |
| Different method, path or body              | `422 idempotency_mismatch`                                            |
| The first request is still running          | `409 idempotency_in_progress`; retry in a moment                      |
| The first request failed with a `5xx`       | Runs again: server errors are not stored                              |
| A key longer than 255 characters            | `400 invalid_idempotency_key`                                         |

Keys belong to the API key that sent them, so two of your servers can't collide even if they
pick the same value. Generate a new key for each new operation, and reuse it only to retry that
operation.
