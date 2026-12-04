---
slug: /
title: Introduction
sidebar_label: Introduction
---

# Introduction

%BRAND% hosts your videos, transcodes and encrypts them, and plays them in an embedded player
that only starts with a short-lived one-time password (OTP) minted by **your** server. Each OTP
can carry its own watermark, allowed websites, and country or IP rules, so a copied embed code is
worthless elsewhere.

## The pieces

| Piece          | Where                                                    | Used by                       |
| -------------- | -------------------------------------------------------- | ----------------------------- |
| REST API       | `%API_URL%/v1/` with `Authorization: Apisecret <key>`    | Your server, never a browser  |
| Player         | `%PLAYER_URL%/v1/?otp=...&playbackInfo=...` in an iframe | Your web pages and apps       |
| `player.js`    | `%PLAYER_URL%/v1/player.js`                              | Pages that control the player |
| Webhooks       | `POST` requests to an https URL you register             | Your server                   |
| OpenAPI schema | `%API_URL%/v1/openapi.json`, also on the reference pages | Code generators, API clients  |

## Where to start

1. Follow the [quickstart](/quickstart): create an API key, mint an OTP and embed the player.
2. Read [how playback is secured](/playback-flow) to see what the OTP protects.
3. Upload your library [through the API](/uploading), and listen for
   [webhooks](/webhooks) to know when each video is ready.
4. Save your usual OTP rules as a [policy](/otp-and-policies) so every request stays short.

The [API reference](/api) lists every endpoint with its parameters, responses and error codes.
It is generated from the same OpenAPI document the API serves at `/v1/openapi.json`.
