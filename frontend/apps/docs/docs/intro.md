---
slug: /
title: Introduction
sidebar_position: 1
---

# Introduction

Upload a video, let the platform transcode and encrypt it, then embed a player that only plays
with a short-lived OTP minted by **your** server.

- **Public API**: `https://api.<domain>/v1/`, authenticated with `Authorization: Apisecret <key>`.
- **Player**: `https://player.<domain>/v1/?otp=...&playbackInfo=...` inside an iframe with
  `allow="encrypted-media"`.
- **Interactive API reference**: served by the backend at `/api/docs/` (Swagger UI) and
  `/api/redoc/`.

These guides grow with each release: uploads, OTPs and playback, webhooks, policies, live
streaming and the mobile SDKs.
