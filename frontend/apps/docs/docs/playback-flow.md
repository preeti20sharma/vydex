---
title: How playback is secured
sidebar_position: 2
---

# How playback is secured

1. Your server calls `POST /v1/videos/{videoId}/otp` with its API secret and per-viewer rules
   (TTL, watermark, allowed domain, IP and country rules, user ID).
2. The API returns `otp` and `playbackInfo`.
3. Your page renders the player iframe with both values.
4. The player opens a playback session. The service checks the OTP's TTL, the embedding domain,
   the viewer's IP and country, and your plan.
5. The player asks the license service for the decryption key using the session token.
6. Encrypted segments stream from the CDN through signed URLs, with the viewer's watermark drawn
   on top.

```bash
curl -X POST "https://api.example.com/v1/videos/$VIDEO_ID/otp" \
  -H "Authorization: Apisecret $API_SECRET" \
  -H "Content-Type: application/json" \
  -d '{"ttl": 300, "userId": "learner-123"}'
```
