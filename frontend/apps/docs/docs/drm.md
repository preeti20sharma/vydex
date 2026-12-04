---
slug: /drm
title: DRM (Widevine, PlayReady, FairPlay)
sidebar_label: DRM
description: Widevine, PlayReady and FairPlay through a multi-DRM provider, the Encrypted tier, license endpoints and offline downloads.
---

# DRM: Widevine, PlayReady and FairPlay

Every %BRAND% video is encrypted. Out of the box, videos are packaged as HLS with AES-128 and DASH
with ClearKey, and the keys are released only to a checked playback session. That tier is shown
as **Encrypted** in the dashboard and in the session's `encryption` field.

Studio-grade DRM adds hardware-backed key protection: Widevine (Chrome, Firefox, Android),
PlayReady (Edge, Windows) and FairPlay (Safari, iOS). It needs a **multi-DRM license provider**
configured for the deployment. When one is active, new videos are packaged for DRM and labelled
**DRM (Widevine, PlayReady, FairPlay)**.

## Providers

The deployment chooses one provider with `DRM_PROVIDER`:

| `DRM_PROVIDER`   | What it is                                                                   |
| ---------------- | ---------------------------------------------------------------------------- |
| `none` (default) | No DRM. AES-128 HLS and ClearKey DASH                                        |
| `mock`           | A test provider: deterministic keys and a fake license. Never for production |
| `pallycon`       | PallyCon / DoveRunner (adapter stub)                                         |
| `ezdrm`          | EZDRM (adapter stub)                                                         |
| `axinom`         | Axinom DRM (adapter stub)                                                    |
| `buydrm`         | BuyDRM KeyOS (adapter stub)                                                  |

The vendor adapters are documented stubs: each lists the settings it needs (`DRM_PALLYCON_*`,
`DRM_EZDRM_*`, `DRM_AXINOM_*`, `DRM_BUYDRM_*` in `.env.example`) and reports itself as not
configured, so the platform keeps using the Encrypted tier until an adapter is implemented. The
deploy check (`manage.py check --deploy`) refuses `mock` and unknown names, and warns about a
stub.

## Packaging

With a provider active, the packager asks it for a content key per video and package and
encrypts:

- **DASH** with **CENC** (`cenc` scheme) and Widevine and PlayReady PSSH boxes;
- **HLS** with **CBCS** for FairPlay, with an `skd://` key URI.

Without a provider, packaging is unchanged (AES-128 HLS, ClearKey DASH). Videos keep the tier they
were packaged with: a DRM-packaged video is never served without DRM. If the provider is removed
later, those videos are refused with `drm_unavailable` (503) until it is back or they are
re-packaged.

## Playback

`POST /v1/playback/session` returns a `drm` block for DRM-packaged videos:

```json
{
  "encryption": "DRM (Widevine, PlayReady, FairPlay)",
  "drm": {
    "provider": "pallycon",
    "systems": ["widevine", "playready", "fairplay"],
    "licenseUrls": {
      "widevine": "https://license.example.com/v1/widevine",
      "playready": "https://license.example.com/v1/playready",
      "fairplay": "https://license.example.com/v1/fairplay"
    },
    "fairplayCertificateUrl": "https://license.example.com/v1/fairplay/certificate",
    "offline": { "allowed": false, "rentalSeconds": 0 }
  }
}
```

The player picks the first system the browser supports, in this order: DRM, then ClearKey, then
AES-128 HLS. It sends the session token as `Authorization: Bearer` on every license and
certificate request.

### License endpoints

| Endpoint                       | Body                      | Answer                                   |
| ------------------------------ | ------------------------- | ---------------------------------------- |
| `POST /v1/widevine`            | The CDM's license request | The license (`application/octet-stream`) |
| `POST /v1/playready`           | The CDM's license request | The license                              |
| `POST /v1/fairplay`            | The SPC                   | The CKC                                  |
| `GET /v1/fairplay/certificate` | (none)                    | Your FairPlay certificate (DER)          |

Each request runs the same session checks as the stream itself (session token, concurrency,
domain, country and IP rules) before the provider is asked for a license. Errors:

| Status | `code`                     | Meaning                                                                          |
| ------ | -------------------------- | -------------------------------------------------------------------------------- |
| 400    | `invalid_request`          | The license request is empty or larger than 64 KB                                |
| 401    | `session_invalid`          | The session token is missing or expired                                          |
| 402    | `plan_feature_unavailable` | FairPlay isn't in your plan                                                      |
| 403    | `drm_not_enabled`          | The video isn't packaged for that system, or no FairPlay certificate is uploaded |
| 403    | `offline_not_allowed`      | `?offline=1` on a session whose OTP didn't allow offline                         |
| 403    | `rental_expired`           | The offline rental period is over                                                |
| 502    | `license_failed`           | The provider refused or failed                                                   |
| 503    | `drm_unavailable`          | No DRM provider is configured                                                    |

## FairPlay

FairPlay uses the Apple certificate you upload under
[Account security](/account-security#ios-and-safari-playback-fairplay). The **iOS/Safari playback**
tab shows the provider and one of these statuses:

| Status               | Meaning                                                           |
| -------------------- | ----------------------------------------------------------------- |
| Provider required    | No provider with FairPlay is configured; Safari plays AES-128 HLS |
| Not in your plan     | Your plan doesn't include FairPlay (the trial doesn't)            |
| Certificate required | Upload your FairPlay certificate to turn it on                    |
| Available            | Safari and iOS viewers get FairPlay licenses                      |

## Offline downloads

An OTP or policy can allow offline playback in an app:

```json
{ "offline": { "allowed": true, "rentalSeconds": 86400 } }
```

`rentalSeconds` is 3600 to 31536000 (one year); the default is 7 days. Offline is accepted only
when all of these hold, otherwise the OTP is refused:

- the provider issues **persistent licenses** (`offline_unavailable` otherwise);
- your plan includes offline downloads (`402 plan_feature_unavailable` otherwise);
- the video is packaged with DRM (`offline_unavailable` otherwise).

A policy's `offline` is dropped quietly for a video that can't be downloaded, so one policy can
serve DRM and Encrypted videos. Licenses requested with `?offline=1` are persistent. The rental
starts with the first persistent license and ends `rentalSeconds` later; after that, licenses are
refused with `rental_expired` (403). The mobile SDKs' download APIs are not implemented yet (see
[Mobile SDKs](/mobile-sdks)).

## Live streams

Live streams use AES-128 HLS with per-stream keys. DRM for live is planned.
