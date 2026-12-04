---
slug: /playback-flow
title: How playback is secured
sidebar_label: How playback is secured
---

# How playback is secured

Every view of a protected video starts with your server. Nothing in your page's HTML is enough to
play the video on its own.

1. **Your server asks for an OTP.** It calls `POST /v1/videos/{videoId}/otp` with its API key and
   the rules for this viewer: how long the OTP may start playback for, the watermark, the websites
   allowed to embed the player, IP and country rules, and the viewer's id, name and email.
2. **The API answers** `{"otp": "...", "playbackInfo": "..."}`. Only a SHA-256 hash of the OTP is
   stored, and `playbackInfo` is a signed reference to the video.
3. **Your page renders the player iframe** with both values in its address.
4. **The player opens a playback session.** The service checks, in order:
   - the OTP is valid and matches `playbackInfo`;
   - the video is ready and not in the trash;
   - your plan is in force;
   - the embedding website, the viewer's IP address and country pass the OTP's rules;
   - the OTP has not already been used by a different viewer.

   The first session binds the OTP to that viewer's IP address and browser, so a copied embed
   code fails anywhere else with `otp_reused`.

5. **The player fetches decryption keys** from the license service with the session token. A key
   is released only for the session's own video, while the video is alive and the plan is in
   force.
6. **Encrypted segments stream** through short-lived signed URLs, with the viewer's watermark drawn
   on top of the picture.

```bash
curl -X POST "%API_URL%/v1/videos/$VIDEO_ID/otp" \
  -H "Authorization: Apisecret $API_SECRET" \
  -H "Content-Type: application/json" \
  -d '{"ttl": 300, "userId": "learner-123"}'
```

## What each rule protects against

| Rule                             | Stops                                                         |
| -------------------------------- | ------------------------------------------------------------- |
| Short `ttl`                      | Embed codes copied from your page and opened later            |
| Viewer binding                   | The same OTP opened from another browser or network           |
| `whitelisthref` (domains)        | Your player embedded on someone else's website                |
| `ipGeo` (countries and IPs)      | Viewing from regions or networks you have not licensed        |
| Watermark (`annotate`)           | Screen recordings that can't be traced back to a viewer       |
| Signed, short-lived segment URLs | Downloading the stream by copying requests from the dev tools |

When a session is refused the player tells the viewer why and shows a short code. See
[Errors](/errors#playback-refusals) for the codes.
