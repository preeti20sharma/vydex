---
slug: /player-sdk
title: player.js SDK
sidebar_label: player.js
---

# `player.js`

`player.js` lets the page around the player iframe control it and listen to it: play and pause
from your own buttons, track progress for a course, or jump to a chapter from a table of
contents. It is about 2 KB gzipped and has no dependencies.

```html
<iframe
  id="lesson"
  src="%PLAYER_URL%/v1/?otp=OTP&playbackInfo=PLAYBACK_INFO"
  allow="encrypted-media; autoplay; fullscreen; picture-in-picture"
  allowfullscreen
></iframe>

<script src="%PLAYER_URL%/v1/player.js"></script>
<script>
  const player = %PLAYER_GLOBAL%.getInstance(document.getElementById('lesson'));

  player.on('ready', ({ duration, qualities }) => console.log('ready', duration, qualities));
  player.on('timeupdate', ({ currentTime, duration }) => saveProgress(currentTime / duration));
  player.on('ended', () => markLessonComplete());

  player.play(); // commands sent before 'ready' are queued and run once the video is ready
</script>
```

`%PLAYER_GLOBAL%.getInstance(iframe)` returns the same object every time for the same iframe.

## Methods

| Method                 | Does                                                                                           |
| ---------------------- | ---------------------------------------------------------------------------------------------- |
| `play()`               | Start or resume playback                                                                       |
| `pause()`              | Pause                                                                                          |
| `seek(seconds)`        | Jump to a time                                                                                 |
| `setSpeed(rate)`       | Change the playback speed, like `1.5`                                                          |
| `setQuality(height)`   | Pick a rendition by height, like `720`, or `'auto'` for adaptive                               |
| `getCurrentTime()`     | A promise of the current time in seconds                                                       |
| `getDuration()`        | A promise of the duration in seconds                                                           |
| `state()`              | A promise of the full state (below)                                                            |
| `on(event, listener)`  | Listen to an event. Returns a function that removes the listener                               |
| `off(event, listener)` | Remove a listener                                                                              |
| `destroy()`            | Stop listening to the iframe and drop queued commands                                          |
| `ready`                | A property: `true` once the video has loaded                                                   |
| `reportIntegrity(v)`   | Mobile apps: send `{ platform, token, appId }` (see [Mobile SDKs](/mobile-sdks#app-integrity)) |

`state()` resolves to:

```json
{
  "currentTime": 95.4,
  "duration": 754.2,
  "paused": false,
  "ended": false,
  "playbackRate": 1,
  "quality": 720,
  "qualities": [240, 360, 480, 720, 1080],
  "ready": true
}
```

If the player doesn't answer within 3 seconds, it resolves to the last state the page heard
about.

## Events

| Event           | Data                        | Fired when                            |
| --------------- | --------------------------- | ------------------------------------- |
| `ready`         | `{ duration, qualities }`   | The video has loaded and can play     |
| `play`          | none                        | Playback starts or resumes            |
| `pause`         | none                        | Playback pauses                       |
| `timeupdate`    | `{ currentTime, duration }` | Up to 4 times a second while playing  |
| `ended`         | none                        | The video reached the end             |
| `error`         | `{ code, message }`         | Playback failed after it had started  |
| `qualitychange` | `{ height }`                | The rendition being played changed    |
| `integrity`     | `{ verdict, provider }`     | An app integrity verdict was recorded |

## Security

The SDK talks to the iframe with `postMessage`. Commands are sent only to the iframe's own origin,
and events are accepted only from that origin and that iframe's window, so another frame on the
page can't pretend to be the player. The SDK can't change the OTP's rules: domains, countries,
the watermark and the viewer binding are all enforced by the player and the server.

## Using it from a bundler

In a React or other bundled app, load the script once and use the global, or wait for it:

```js
function loadPlayerSdk() {
  return new Promise((resolve, reject) => {
    if (window.%PLAYER_GLOBAL%) return resolve(window.%PLAYER_GLOBAL%);
    const script = document.createElement('script');
    script.src = '%PLAYER_URL%/v1/player.js';
    script.onload = () => resolve(window.%PLAYER_GLOBAL%);
    script.onerror = reject;
    document.head.appendChild(script);
  });
}

const sdk = await loadPlayerSdk();
const player = sdk.getInstance(iframeRef.current);
```
