# React Native SDK (preview)

`@vaultstream/mobile-sdk-react-native` plays your protected videos in a React Native app. This
preview wraps the web player in a WebView, so it uses the same OTP flow, player profile, theme,
watermark and security checks as a web embed. A native player and offline downloads are typed
here but not implemented yet.

The brand name, player host and API host come from the repository's `brand.json`.

## Install

The package lives in this monorepo's pnpm workspace (`frontend/packages/mobile-sdk-react-native`)
and is not published to npm yet. In your app:

```sh
npm install react-native-webview
# then add this package from a git checkout or a packed tarball (pnpm pack)
```

Peer dependencies: `react` 19.1+, `react-native` 0.79+, `react-native-webview` 13+.

## Play a video

Your server mints an OTP exactly as for the web (`POST /v1/videos/{id}/otp` with your API secret)
and gives the app `otp` and `playbackInfo`. Never put the API secret in the app.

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
      onTimeUpdate={({ currentTime }) => console.log(currentTime)}
      onError={({ code, message }) => console.warn(code, message)}
    />
  );
}
```

- **`baseUrl`** is the site the player treats as its embedding page. Add that domain to the OTP's
  `whitelisthref` (or the account whitelist), or leave the whitelist empty for app-only OTPs.
- **`player`** is a player profile id from **Player studio**. The same profile drives the web
  player and the SDKs, so colors, controls, captions and the end screen match. `primaryColor`,
  `autoplay`, `controls`, `startTime`, `speed` and `ccLanguage` work like the web player's URL
  parameters.
- **`playerUrl`** points at your own player host; it defaults to the brand's production host.

### Events and commands

The bridge mirrors `player.js`:

| `player.js`                            | React Native                                                                                       |
| -------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `on('ready' \| 'play' \| 'pause' ...)` | `onReady`, `onPlay`, `onPause`, `onTimeUpdate`, `onEnded`, `onError`, `onQualityChange`, `onEvent` |
| `play()`, `pause()`, `seek(s)`         | `ref.current.play()`, `.pause()`, `.seek(s)`                                                       |
| `setSpeed(r)`, `setQuality(h)`         | `.setSpeed(r)`, `.setQuality(720 \| 'auto')`                                                       |
| `reportIntegrity(verdict)`             | `.reportIntegrity(verdict)`, or `useAppIntegrity`                                                  |

Messages from the page are parsed and checked before they reach your callbacks, and the WebView
only loads the wrapper page, the player host and `baseUrl`.

## App integrity verdicts

```tsx
const player = useRef<VaultstreamPlayerHandle>(null);
const integrity = useAppIntegrity(player, async () => ({
  platform: Platform.OS === 'ios' ? 'ios' : 'android',
  token: await MyIntegrityModule.getToken(), // Play Integrity or App Attest, from your native code
  appId: 'com.example.academy',
}));

<VaultstreamPlayer ref={player} onReady={integrity.onReady} onIntegrity={integrity.onIntegrity} ... />;
```

The player sends the token with its own session to `POST /v1/playback/integrity`, so your app never
handles the session token. With a session token of your own, call `sendIntegrityVerdict` instead.
The server records each verdict as an `app_integrity` security event in the piracy tracker.

## What's stubbed

| API                                                                   | Status                                                                                                                                                                                                                                 |
| --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `VaultstreamPlayer` (WebView)                                         | Works. Plays the Encrypted tier (AES-128/ClearKey) or the DRM the WebView's browser engine supports.                                                                                                                                   |
| `createNativePlayer()`                                                | Typed only. Rejects with `NotImplementedError`.                                                                                                                                                                                        |
| `download()`, `listDownloads()`, `deleteDownload()`, `rentalExpiry()` | Typed only. Reject with `NotImplementedError`. The OTP API already accepts `offline: {allowed, rentalSeconds}` when the deployment's DRM provider issues persistent licenses.                                                          |
| Integrity verdicts                                                    | Sent and recorded. The server marks every verdict `unverified` until verification is set up: that needs your Google Cloud project (Play Integrity) and Apple team (App Attest) credentials. Both are free, but they are your accounts. |

## Roadmap

1. Native player: Media3 ExoPlayer (Android) and AVPlayer (iOS) with Widevine and FairPlay through
   the license service, the same profile and watermark.
2. Offline downloads with persistent DRM licenses and rental expiry.
3. Server-side verification of Play Integrity and App Attest verdicts, feeding piracy scores.
4. Publishing to npm.

## Development

```sh
pnpm --filter @vaultstream/mobile-sdk-react-native typecheck
pnpm --filter @vaultstream/mobile-sdk-react-native test
```

The tests cover the page builder, the bridge, the integrity client and the stubs. The WebView
component is typechecked against `react-native` and `react-native-webview`, but it isn't rendered
in tests.
