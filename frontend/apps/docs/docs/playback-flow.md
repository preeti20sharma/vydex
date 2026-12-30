---
title: How playback is secured
sidebar_position: 2
---

# How playback is secured

1. Your server calls `POST /v1/videos/{videoId}/otp` with its API secret and per-viewer rules
   (TTL, watermark, allowed domain, IP and country rules, user ID).
2. The API returns `otp` and `playbackInfo`.
3. Your page renders the player iframe with both values.
4. The player opens a playback session. The service checks the OTP's TTL, the embedding domain
   (against your registered websites and the OTP's own list), the viewer's IP and country, and your plan.
5. The player asks the license service for the decryption key using the session token.
6. Encrypted segments stream from the CDN through signed URLs, with the viewer's watermark drawn
   on top.

```bash
curl -X POST "https://api.example.com/v1/videos/$VIDEO_ID/otp" \
  -H "Authorization: Apisecret $API_SECRET" \
  -H "Content-Type: application/json" \
  -d '{"ttl": 300, "userId": "learner-123"}'
```

## Registered websites

List your websites in the dashboard under **Security**. From then on every video plays only on
those sites, including through links you have already shared. `whitelisthref` on an OTP can narrow
the list for one viewer but can't add to it. While the list is empty, videos play on any site.

## The watermark

Send `email`, `name` or `userId` and it moves over the video by default (the first of the three
that you send). Use `annotate` to design your own watermark, or send `"annotate": []` for none.

## What the encryption does

Streams are encrypted and the keys come from our own license service: ClearKey for DASH in Chrome,
Edge and Firefox, and AES-128 for HLS in Safari and on iPhone. This stops ordinary download tools.
It does not use Widevine, FairPlay or PlayReady, and it can't black out a screen recording. The
watermark is there so that a recording can be traced to the viewer who made it.
