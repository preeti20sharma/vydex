---
slug: /mobile-sdks
title: Mobile SDKs (preview)
sidebar_label: Mobile SDKs (preview)
description: Play protected videos in React Native and Flutter apps with the WebView player, and send app integrity verdicts.
---

# Mobile SDKs (preview)

The React Native and Flutter SDKs play %BRAND% videos in apps. This preview wraps the web player in
a WebView, so apps get the same OTP flow, [player profile](/player-parameters), theme, watermark
and security checks as a web embed.

| Feature                | Preview status                                                       |
| ---------------------- | -------------------------------------------------------------------- |
| WebView player         | Works. Events and commands mirror [`player.js`](/player-sdk)         |
| Native player          | Typed API only; calls report "not implemented"                       |
| Offline downloads      | Typed API only; calls report "not implemented"                       |
| App integrity verdicts | Sent and recorded as `unverified` security events (not verified yet) |

Neither SDK is published to a package registry yet. The React Native package is
`frontend/packages/mobile-sdk-react-native` and the Flutter package is
`sdks/flutter/vaultstream_player` in the %BRAND% repository; each has a README with the full API.

## How playback works

1. Your **server** mints an OTP exactly as for the web: `POST /v1/videos/{id}/otp` with your API
   secret ([OTP and policies](/otp-and-policies)). Never put the API secret in an app.
2. The app passes `otp` and `playbackInfo` to the SDK's player component.
3. The component loads a small wrapper page in a WebView that embeds `%PLAYER_URL%/v1/` with those
   parameters, and relays the player's events to your callbacks.

`baseUrl` is the site the player treats as its embedding page. Add that domain to the OTP's
`whitelisthref` (or the account whitelist), or leave the whitelist empty for app-only OTPs. The
WebView only navigates to the wrapper page, the player host and `baseUrl`.

## React Native

```tsx
import { useRef } from 'react';
import {
  VaultstreamPlayer,
  type VaultstreamPlayerHandle,
} from '@vaultstream/mobile-sdk-react-native';

export function Lesson({ otp, playbackInfo }: { otp: string; playbackInfo: string }) {
  const player = useRef<VaultstreamPlayerHandle>(null);
  return (
    <VaultstreamPlayer
      ref={player}
      style={{ width: '100%', aspectRatio: 16 / 9 }}
      otp={otp}
      playbackInfo={playbackInfo}
      baseUrl="https://app.example.com"
      player="3"
      onReady={({ duration }) => console.log('ready', duration)}
      onError={({ code, message }) => console.warn(code, message)}
    />
  );
}
```

Peer dependencies: `react-native` 0.79+ and `react-native-webview` 13+. Commands:
`player.current.play()`, `.pause()`, `.seek(seconds)`, `.setSpeed(rate)`, `.setQuality(720)`.

## Flutter

```dart
final controller = VaultstreamPlayerController();

VaultstreamPlayer(
  otp: otp,
  playbackInfo: playbackInfo,
  baseUrl: 'https://app.example.com',
  player: '3',
  controller: controller,
  onReady: (duration, qualities) => debugPrint('ready $duration'),
  onError: (code, message) => debugPrint('$code $message'),
);

await controller.seek(60);
```

Requires Flutter 3.22+ and `webview_flutter`.

## Player options

Both SDKs accept the [player parameters](/player-parameters) the web player reads from its URL:
`player` (a Player studio profile, which also sets the theme and controls), `primaryColor`,
`autoplay`, `controls`, `startTime`, `speed` and `ccLanguage`.

## Events

| `player.js`              | React Native                   | Flutter                        |
| ------------------------ | ------------------------------ | ------------------------------ |
| `ready`                  | `onReady`                      | `onReady`                      |
| `play`, `pause`, `ended` | `onPlay`, `onPause`, `onEnded` | `onPlay`, `onPause`, `onEnded` |
| `timeupdate`             | `onTimeUpdate`                 | `onTimeUpdate`                 |
| `qualitychange`          | `onQualityChange`              | `onQualityChange`              |
| `error`                  | `onError`                      | `onError`                      |
| any of them              | `onEvent`                      | `onEvent`                      |

## App integrity

An app can send a Play Integrity token (Android) or an App Attest assertion (iOS) for the playback
session. The SDKs route it through the player, so the app never handles the session token:

- React Native: `useAppIntegrity(playerRef, getVerdict)` or `playerRef.current.reportIntegrity(verdict)`.
- Flutter: `IntegrityClient.viaPlayer(controller, getVerdict)`; the answer arrives in `onIntegrity`.

The player posts it to `POST /v1/playback/integrity`:

```json
{ "platform": "android", "token": "<Play Integrity token>", "appId": "com.example.app" }
```

with the session token as `Authorization: Bearer`. Today the backend runs in **stub mode**: it
doesn't verify the token, records an `app_integrity` security event marked `unverified` (with a
fingerprint of the token, never the token itself), and answers `{"verdict": "unverified"}`.
Playback is never blocked on a verdict in stub mode, and these events don't count as blocked
playback in [Analytics](/analytics).

## Offline downloads

`download(otp, playbackInfo)`, `listDownloads()`, `deleteDownload(id)` and `rentalExpiry(id)` are
typed but not implemented: they reject (React Native) or throw (Flutter) with a "not implemented"
error. Offline playback also needs a DRM provider with persistent licenses and an OTP with
`offline.allowed`; see [DRM](/drm#offline-downloads).
