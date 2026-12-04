# vaultstream_player (Flutter, preview)

Plays your protected videos in a Flutter app. This preview wraps the web player in a WebView
(`webview_flutter`), so it uses the same OTP flow, player profile, theme, watermark and security
checks as a web embed. A native player and offline downloads are typed here but not implemented.

It is not published to pub.dev. It lives at `sdks/flutter/vaultstream_player` in the repository
because it isn't part of the pnpm workspace.

## Install

```yaml
dependencies:
  vaultstream_player:
    git:
      url: <this repository>
      path: sdks/flutter/vaultstream_player
```

Requirements: Flutter 3.22+, Dart 3.4+. Android needs `INTERNET` permission. iOS plays inline
(`allowsInlineMediaPlayback`) and starts without a tap when `autoplay` is set.

## Play a video

Your server mints an OTP exactly as for the web (`POST /v1/videos/{id}/otp` with your API secret)
and gives the app `otp` and `playbackInfo`. Never put the API secret in the app.

```dart
final controller = VaultstreamPlayerController();

VaultstreamPlayer(
  otp: otp,
  playbackInfo: playbackInfo,
  baseUrl: 'https://app.example.com',
  player: '3', // a Player studio profile: the same one the web player uses
  controller: controller,
  onReady: (duration, qualities) => debugPrint('ready $duration'),
  onTimeUpdate: (time, duration) => debugPrint('$time'),
  onError: (code, message) => debugPrint('$code $message'),
);

await controller.play();
await controller.seek(60);
await controller.setQuality(720); // null for adaptive
```

- **`baseUrl`** is the site the player treats as its embedding page. Add that domain to the OTP's
  `whitelisthref` (or the account whitelist), or leave the whitelist empty for app-only OTPs.
- **`player`**, `primaryColor`, `autoplay`, `controls`, `startTime`, `speed` and `ccLanguage` work
  like the web player's URL parameters.
- **Events** mirror `player.js`: `onReady`, `onPlay`, `onPause`, `onTimeUpdate`, `onEnded`,
  `onError`, `onQualityChange`, `onIntegrity`, and `onEvent` for all of them.
- The WebView only loads the wrapper page, the player host and `baseUrl`. Messages from the page
  are parsed and checked before they reach your callbacks.

## App integrity verdicts

Get a Play Integrity token (Android) or an App Attest assertion (iOS) in your platform code, then:

```dart
onReady: (_, __) => IntegrityClient.viaPlayer(controller, () async => IntegrityVerdict(
      platform: Platform.isIOS ? 'ios' : 'android',
      token: await myIntegrityChannel.invokeMethod<String>('token') ?? '',
      appId: 'com.example.academy',
    )),
onIntegrity: (verdict, provider) => debugPrint('integrity: $verdict'),
```

The player sends the token with its own session to `POST /v1/playback/integrity`, so the app never
handles the session token. With a session token of your own, use `IntegrityClient().send(...)`.

## What's stubbed

| API | Status |
| --- | --- |
| `VaultstreamPlayer` (WebView) | Works. Plays the Encrypted tier (AES-128/ClearKey), or the DRM the platform WebView supports. |
| `createNativePlayer()` | Typed only. Throws `NotImplementedYet`. |
| `VaultstreamOffline` (`download`, `listDownloads`, `deleteDownload`, `rentalExpiry`) | Typed only. Throws `NotImplementedYet`. The OTP API already accepts `offline: {allowed, rentalSeconds}` when the deployment's DRM provider issues persistent licenses. |
| Integrity verdicts | Sent and recorded. Every verdict is `unverified` until verification is set up: that needs your Google Cloud project (Play Integrity) and Apple team (App Attest) credentials. Both services are free, but the accounts are yours. |

## Roadmap

1. Native player: Media3 ExoPlayer (Android) and AVPlayer (iOS) with Widevine and FairPlay through
   the license service.
2. Offline downloads with persistent DRM licenses and rental expiry.
3. Server-side verification of integrity verdicts, feeding piracy scores.
4. Publishing to pub.dev.

## Development

```sh
flutter pub get
flutter analyze
flutter test
cd example && flutter create . --platforms=android,ios && flutter run \
  --dart-define=OTP=... --dart-define=PLAYBACK_INFO=...
```

The tests cover the page builder, the bridge, the stubs and the integrity client. The example has
no platform folders checked in; `flutter create .` adds them.

> This package was written without a Flutter SDK on the build machine, so `flutter analyze` and
> `flutter test` have not been run on it yet.

The brand name and hosts in `lib/src/brand.dart` follow the repository's `brand.json`; update both
together when renaming.
