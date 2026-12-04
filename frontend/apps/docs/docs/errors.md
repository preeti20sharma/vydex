---
slug: /errors
title: Errors
sidebar_label: Errors
---

# Errors

Every error answer is JSON with the same shape:

```json
{ "code": "video_not_found", "message": "No video with this id." }
```

- `code` is stable. Branch on it in your code.
- `message` is a readable sentence for people. It may be reworded at any time, so never parse it.
- `details` appears on validation errors (`code: "invalid"`), with a list of messages per field:

```json
{
  "code": "invalid",
  "message": "Some fields are invalid.",
  "details": { "ttl": ["Ensure this value is greater than or equal to 30."] }
}
```

The HTTP status tells you what kind of problem it is:

| Status | Means                                                   | What to do                                                  |
| ------ | ------------------------------------------------------- | ----------------------------------------------------------- |
| 400    | The request is invalid                                  | Fix the request; retrying it unchanged won't help           |
| 401    | No API key, or an unknown or revoked one                | Check the `Authorization: Apisecret <key>` header           |
| 402    | A plan limit stops the request                          | Free up space, or change plan in the dashboard              |
| 403    | The key's level is too low                              | Use a key with the level the operation names                |
| 404    | No such object in your organization                     | Check the id; another organization's ids look like this too |
| 409    | The object is in a state that doesn't allow this        | Read the object again and decide                            |
| 422    | An `Idempotency-Key` was reused for a different request | Use a new key for a new operation                           |
| 429    | Too many requests for this key                          | Wait for `Retry-After` seconds                              |
| 5xx    | Something failed on our side                            | Retry with backoff; idempotent requests are safe to retry   |

## Common codes

| Status | `code`                                                                  | When                                                                  |
| ------ | ----------------------------------------------------------------------- | --------------------------------------------------------------------- |
| 400    | `invalid`                                                               | A field is missing, has the wrong type or is out of range (`details`) |
| 400    | `parse_error`                                                           | The body is not valid JSON                                            |
| 400    | `unsupported_type`                                                      | The upload is not a video file, or a poster is not JPG or PNG         |
| 400    | `too_large`, `empty_file`                                               | The file is over the size limit, or empty                             |
| 400    | `upload_incomplete`                                                     | Parts of an upload are missing when completing it                     |
| 400    | `invalid_ids`                                                           | `DELETE /videos` needs 1 to 100 ids in `?ids=`                        |
| 400    | `invalid_rules`                                                         | A domain, country code or IP range in an OTP or policy can't be read  |
| 400    | `invalid_watermark`                                                     | A watermark layer is invalid                                          |
| 400    | `invalid_chapter`                                                       | A chapter has no title, starts outside the video, or shares a start   |
| 400    | `too_many_chapters`                                                     | More than 200 chapters                                                |
| 400    | `invalid_language`                                                      | A caption language is not a code like `en`, `hi` or `pt-BR`           |
| 400    | `invalid_captions`                                                      | A caption file is not valid SRT or WebVTT                             |
| 400    | `file_too_large`                                                        | A caption file is over 2 MB                                           |
| 400    | `offline_unavailable`, `invalid_offline`                                | Offline downloads need DRM with persistent licenses; see [DRM](/drm)  |
| 400    | `https_required`, `private_address`, `unresolvable_host`, `invalid_url` | A webhook URL can't be used                                           |
| 400    | `invalid_events`                                                        | A webhook needs at least one known event                              |
| 400    | `invalid_idempotency_key`                                               | The `Idempotency-Key` header is longer than 255 characters            |
| 401    | `not_authenticated`                                                     | No `Authorization: Apisecret ...` header                              |
| 401    | `authentication_failed`                                                 | The key is unknown or revoked, or the header is malformed             |
| 402    | `plan_inactive`                                                         | Your plan has ended                                                   |
| 402    | `video_limit`                                                           | Your plan's video count is reached                                    |
| 402    | `storage_limit`                                                         | The file is larger than your remaining storage                        |
| 403    | `permission_denied`                                                     | The key's level is too low; the message names the level needed        |
| 404    | `video_not_found`                                                       | No such video, or it is in the trash                                  |
| 404    | `folder_not_found`                                                      | No such folder                                                        |
| 404    | `file_not_found`                                                        | No such poster or caption track on this video                         |
| 404    | `policy_not_found`                                                      | No such policy                                                        |
| 404    | `watermark_template_not_found`                                          | No such watermark template                                            |
| 404    | `player_not_found`                                                      | No such player profile                                                |
| 404    | `webhook_not_found`                                                     | No such webhook                                                       |
| 409    | `video_not_ready`                                                       | OTPs need a video that has finished processing                        |
| 409    | `not_uploading`                                                         | The upload was already completed                                      |
| 409    | `not_ready`                                                             | A poster frame can only be picked once the video is ready             |
| 409    | `poster_in_use`                                                         | The current poster can't be deleted; set another first                |
| 409    | `duplicate_name`                                                        | A folder or policy with this name already exists                      |
| 409    | `language_taken`                                                        | The video already has captions in this language                       |
| 409    | `too_many_tracks`                                                       | A video can have up to 40 caption tracks                              |
| 409    | `policy_limit`, `webhook_limit`                                         | Up to 100 policies and 20 webhooks per organization                   |
| 409    | `idempotency_in_progress`                                               | The first request with this `Idempotency-Key` is still running        |
| 422    | `idempotency_mismatch`                                                  | This `Idempotency-Key` was used for a different request               |
| 429    | `rate_limited`                                                          | See [rate limits](/rate-limits-and-idempotency)                       |

Each operation in the [API reference](/api) lists the statuses it can answer, with examples.

## Playback refusals

When the player can't start a video it shows the viewer a short explanation with one of these
codes underneath. They come from your OTP's rules or the video's state, not from your API key, so
ask viewers who report a problem for the code. Errors after playback has started are also sent
to the page as [`player.js`](/player-sdk) `error` events.

| `code`                  | Why                                                                    |
| ----------------------- | ---------------------------------------------------------------------- |
| `otp_invalid`           | The OTP is unknown or its `ttl` has passed. Mint a fresh one           |
| `otp_reused`            | The OTP was already started by a different viewer or browser           |
| `playback_info_invalid` | `playbackInfo` is missing, changed, or belongs to another video        |
| `video_unavailable`     | The video was deleted, or is in the trash                              |
| `video_not_ready`       | The video is still processing                                          |
| `plan_inactive`         | Your plan has ended                                                    |
| `domain_not_allowed`    | The page embedding the player is not in `whitelisthref`                |
| `domain_unknown`        | A domain rule is set but the embedding page could not be identified    |
| `ip_not_allowed`        | The viewer's network is not in `ipGeo.ips`                             |
| `country_not_allowed`   | The viewer's country is blocked, or not in the allow list              |
| `country_unknown`       | A country rule is set but the viewer's country could not be determined |
| `session_invalid`       | The playback session expired (after 6 hours); reload the page          |
