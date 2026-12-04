---
slug: /player-parameters
title: Player URL parameters
sidebar_label: URL parameters
---

# Player URL parameters

The player runs in an iframe at `%PLAYER_URL%/v1/`. Two parameters are required, and the rest
change how it looks and starts. None of the optional parameters can loosen your security rules:
those live in the OTP.

```html
<iframe
  src="%PLAYER_URL%/v1/?otp=OTP&playbackInfo=PLAYBACK_INFO&primaryColor=0EA5E9&ccLanguage=en&t=30"
  style="border: 0; width: 100%; aspect-ratio: 16 / 9"
  allow="encrypted-media; autoplay; fullscreen; picture-in-picture"
  allowfullscreen
></iframe>
```

Keep the `allow` attribute: `encrypted-media` lets the player decrypt the video, and the others
let viewers use autoplay, full screen and picture-in-picture.

## Required

| Parameter      | Value                                     |
| -------------- | ----------------------------------------- |
| `otp`          | The `otp` from `POST /v1/videos/{id}/otp` |
| `playbackInfo` | The `playbackInfo` from the same answer   |

## Optional

| Parameter      | Value                      | Effect                                                                                      |
| -------------- | -------------------------- | ------------------------------------------------------------------------------------------- |
| `player`       | A player profile id        | Use this profile from Player studio instead of your default one. `theme` is accepted too    |
| `primaryColor` | Hex color, like `0EA5E9`   | The accent color of the controls. Leave out the `#`, or encode it as `%23`                  |
| `ccLanguage`   | A language code, like `en` | Turn on the caption track in this language at start                                         |
| `autoplay`     | `1`                        | Start playing at once. Browsers only allow this muted, so the video starts muted            |
| `controls`     | `on`, `off` or `native`    | `on` (default) shows the custom controls, `off` hides them, `native` uses the browser's     |
| `loop`         | `1`                        | Start again at the end instead of showing the end screen                                    |
| `litemode`     | `1`                        | A minimal control bar: no quality, speed, caption, volume or skip buttons, logo or chapters |
| `t`            | Seconds, like `95.5`       | Start at this time                                                                          |
| `speed`        | `0.25` to `4`              | Start at this playback speed                                                                |

Flags accept `1`, `true` or `on`. Values that don't parse are ignored, so a typo falls back to the
default instead of breaking the embed.

## Player profiles

Most of the player's look is set in the dashboard under **Player studio**, as named profiles:
colors, which controls appear, skip and speed options, caption style, logo and end screen. One
profile is the default for every embed. Pick another per OTP with the OTP's `player` field (or a
[policy](/otp-and-policies#policies)), or per embed with `player=<id>` in the address. When both
are set, the OTP's profile wins. The other URL parameters are applied on top of the profile.
