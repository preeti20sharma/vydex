---
slug: /otp-and-policies
title: OTP options and policies
sidebar_label: OTPs and policies
---

# OTP options and policies

`POST /v1/videos/{videoId}/otp` mints the one-time password a player needs to start a video. It
needs a key at the `otpCreator` level or higher, and the video must be `ready`. Every field of
the body is optional; an empty body gives a five-minute OTP with no extra rules.

```bash
curl -X POST "%API_URL%/v1/videos/$VIDEO_ID/otp" \
  -H "Authorization: Apisecret $API_SECRET" \
  -H "Content-Type: application/json" \
  -d '{
    "ttl": 600,
    "whitelisthref": "learn.example.com, *.example.org",
    "ipGeo": {"allow": ["IN", "US"], "except": ["203.0.113.7"]},
    "userId": "learner-123",
    "name": "Sam Rivera",
    "email": "sam@example.com",
    "annotate": [
      {"type": "moving", "text": "{email} {ip}", "color": "#FFFFFF", "opacity": 0.5, "size": 16, "interval": 5000},
      {"type": "static", "text": "{date}", "opacity": 0.3, "size": 12, "x": 0.02, "y": 0.95}
    ]
  }'
```

The answer is `{"otp": "...", "playbackInfo": "..."}`. Put both in the
[player's address](/quickstart#3-embed-the-player).

## Fields

| Field                 | Type                   | Meaning                                                                                                                                  |
| --------------------- | ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `ttl`                 | integer                | Seconds the OTP can start playback for, 30 to 604800 (7 days). Default 300. A session already running is not cut off                     |
| `annotate`            | list, or a JSON string | Watermark layers (below)                                                                                                                 |
| `watermarkTemplateId` | integer                | A watermark template saved in the dashboard's Player studio, instead of `annotate`                                                       |
| `whitelisthref`       | string or list         | Websites that may embed the player: `"example.com, *.example.org"` or `["example.com"]`                                                  |
| `ipGeo`               | object                 | Country and IP rules (below)                                                                                                             |
| `userId`              | string, up to 128      | Your id for the viewer. Fills `{userId}` in the watermark                                                                                |
| `name`                | string, up to 100      | Fills `{name}`                                                                                                                           |
| `email`               | string, up to 254      | Fills `{email}`                                                                                                                          |
| `player`              | string                 | A player profile id from Player studio; otherwise the default profile is used                                                            |
| `policyId`            | string                 | Apply a saved [policy](#policies)                                                                                                        |
| `offline`             | object                 | `{"allowed": true, "rentalSeconds": 86400}` allows offline downloads; needs DRM with persistent licenses ([DRM](/drm#offline-downloads)) |

### Domains

`example.com` matches that domain and its `www.` form. `*.example.com` matches its subdomains
only. With any domain rule, a page that can't be identified is refused (`domain_unknown`), so the
rule fails closed.

### Countries and IPs

`ipGeo` has up to four lists:

| Key      | Holds                       | Effect                                |
| -------- | --------------------------- | ------------------------------------- |
| `ips`    | IP addresses or CIDR ranges | Only these networks may play          |
| `except` | IP addresses or CIDR ranges | These networks skip the country rules |
| `allow`  | Two-letter country codes    | Only these countries may play         |
| `block`  | Two-letter country codes    | These countries may not play          |

The viewer's country is worked out from their connection when the session starts. When it can't
be determined, any country rule refuses playback (`country_unknown`), so the rule fails closed.

### Watermark layers

Up to 5 layers. Each is either moving text that jumps to a new place every `interval`
milliseconds, or text fixed at a position:

```json
[
  {
    "type": "moving",
    "text": "{email}",
    "color": "#FFFFFF",
    "opacity": 0.6,
    "size": 16,
    "interval": 5000,
    "skip": 0
  },
  {
    "type": "static",
    "text": "{name}",
    "color": "#FFFFFF",
    "opacity": 0.4,
    "size": 14,
    "x": 0.05,
    "y": 0.05
  }
]
```

| Property   | Range                | Default   |
| ---------- | -------------------- | --------- |
| `text`     | up to 200 characters | required  |
| `color`    | `#RRGGBB`            | `#FFFFFF` |
| `opacity`  | 0.05 to 1            | 0.6       |
| `size`     | 8 to 72 (pixels)     | 16        |
| `interval` | 1000 to 60000 (ms)   | 5000      |
| `skip`     | 0 to 60000 (ms)      | 0         |
| `x`, `y`   | 0 to 1               | 0.05      |

`skip` hides a moving layer for that long between moves. The text can use `{name}`, `{email}`,
`{userId}`, `{ip}` and `{date}`, filled in for each viewer when playback starts.

The common `annotate` format from other platforms is accepted too: `rtext` for moving and `text`
for static layers, `alpha` for opacity, colors as `0xRRGGBB`, and numbers sent as strings.

## Policies

A policy is a named, reusable set of OTP rules. Instead of repeating the same domains, country
rules and watermark in every request, save them once and send `policyId`:

```json
{ "policyId": "12", "userId": "learner-123", "email": "sam@example.com" }
```

Manage policies in the dashboard under **Developers**, then **Policies**, or with the API:

| Request                  | Level  | Does                            |
| ------------------------ | ------ | ------------------------------- |
| `GET /v1/policy`         | viewer | List policies                   |
| `POST /v1/policy`        | editor | Create one (`name` is required) |
| `GET /v1/policy/{id}`    | viewer | Get one                         |
| `PUT /v1/policy/{id}`    | editor | Change only the fields sent     |
| `DELETE /v1/policy/{id}` | editor | Delete it                       |

A policy uses the OTP request's own field names:

```bash
curl -X POST "%API_URL%/v1/policy" \
  -H "Authorization: Apisecret $API_SECRET" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Course videos",
    "description": "Our LMS only, India and the US",
    "ttl": 900,
    "whitelisthref": ["learn.example.com"],
    "ipGeo": {"allow": ["IN", "US"]},
    "annotate": [{"type": "moving", "text": "{email}"}],
    "player": null,
    "offline": {"allowed": false}
  }'
```

A policy holds either `annotate` layers or a `watermarkTemplateId`, not both. Names are unique in
your organization (`409 duplicate_name`), and an organization can have up to 100 policies
(`409 policy_limit`).

### How a policy merges into an OTP request

The policy only fills in what the request leaves out. Any field the request sends wins, whole:

| OTP request field                   | Policy field          | Rule                                                                                           |
| ----------------------------------- | --------------------- | ---------------------------------------------------------------------------------------------- |
| `ttl`                               | `ttl`                 | The request's, else the policy's, else 300 seconds                                             |
| `whitelisthref`                     | `whitelisthref`       | The request's list replaces the policy's                                                       |
| `ipGeo`                             | `ipGeo`               | The request's object replaces the policy's; keys are not merged one by one                     |
| `annotate` or `watermarkTemplateId` | watermark or template | Either request field replaces the policy's watermark                                           |
| `player`                            | `player`              | The request's, else the policy's                                                               |
| `userId`, `name`, `email`           | (none)                | Always from the request                                                                        |
| `offline`                           | `offline`             | The request's, else the policy's; the policy's is dropped for a video that can't be downloaded |

"Sends" means the field is present and not `null`. An empty string or list counts as sent, so
`"whitelisthref": ""` drops the policy's domain rule for that one OTP. For example, with the
"Course videos" policy above:

```json
{ "policyId": "12", "ipGeo": { "allow": ["GB"] }, "email": "sam@example.com" }
```

plays on `learn.example.com` only (from the policy), in Great Britain only (the request's `ipGeo`
replaces the policy's whole object), for 900 seconds, with the policy's moving email watermark.

## Errors

| Status | `code`                         | Meaning                                                                        |
| ------ | ------------------------------ | ------------------------------------------------------------------------------ |
| 400    | `invalid`                      | A field has the wrong type or range; `details` says which                      |
| 400    | `invalid_rules`                | A domain, country code or IP range could not be read                           |
| 400    | `invalid_watermark`            | A watermark layer is invalid; the message says which                           |
| 400    | `invalid_offline`              | `offline` isn't `{"allowed": bool, "rentalSeconds": 3600-31536000}`            |
| 400    | `offline_unavailable`          | Offline needs a DRM provider with persistent licenses and a DRM-packaged video |
| 402    | `plan_feature_unavailable`     | Your plan doesn't include offline downloads                                    |
| 404    | `video_not_found`              | No such video in your organization, or it is in the trash                      |
| 404    | `policy_not_found`             | No such policy in your organization                                            |
| 404    | `watermark_template_not_found` | No such watermark template                                                     |
| 404    | `player_not_found`             | No such player profile                                                         |
| 409    | `video_not_ready`              | The video is still processing                                                  |
| 429    | `rate_limited`                 | Too many OTP requests; see [rate limits](/rate-limits-and-idempotency)         |
