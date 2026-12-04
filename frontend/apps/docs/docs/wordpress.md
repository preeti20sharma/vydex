---
slug: /wordpress
title: WordPress plugin
sidebar_label: WordPress
description: Embed protected videos in WordPress with a shortcode or block, with a fresh OTP and a viewer watermark on every page view.
---

# WordPress plugin

The %BRAND% Video plugin embeds protected videos in WordPress with a shortcode or a block. Every
page view gets a fresh one-time playback token (OTP) from the server side of your site, with the
signed-in user's name, email and ID as a watermark. Your API secret never reaches the browser.

Requirements: WordPress 6.3 or later and PHP 8.1 or later. The plugin is GPL-2.0-or-later.

## Install

1. Take the plugin folder `integrations/wordpress/vaultstream` from your %BRAND% release and zip
   it, so the zip contains `vaultstream/vaultstream.php`.
2. In WordPress, go to **Plugins › Add New › Upload Plugin**, upload the zip and activate
   **%BRAND% Video**. (Or copy the folder into `wp-content/plugins/`.)
3. In the %BRAND% dashboard, open **Developers › API keys** and create a key with the
   **OTP creator** permission.
4. In WordPress, open **Settings › %BRAND%** and paste the key.

## Settings

| Setting                | What it does                                                                                    |
| ---------------------- | ----------------------------------------------------------------------------------------------- |
| Get OTPs from          | **The API directly** with the stored key, or **My own server endpoint** (below)                 |
| API secret             | Stored in its own option with autoload off; never printed back. Leave empty to keep it          |
| Your OTP endpoint      | Server mode only                                                                                |
| API URL, Player URL    | `%API_URL%` and `%PLAYER_URL%` unless you run your own deployment                               |
| Default player profile | A profile id from Player studio                                                                 |
| OTP lifetime           | Seconds a rendered page can start playback, 30 to 86400 (default 300)                           |
| Play only on this site | Adds your site's domain to each OTP's `whitelisthref`                                           |
| Watermark              | Shows the signed-in user's details; text with `{name}`, `{email}`, `{userId}`, `{ip}`, `{date}` |

Only users with the `manage_options` capability can open or save the page, and every save is
checked with a nonce. Deleting the plugin removes its settings and the stored secret.

## Shortcode

```text
[vaultstream id="VIDEO_ID"]
[vaultstream id="VIDEO_ID" player="3" title="Lesson 1"]
[vaultstream id="VIDEO_ID" watermark="off" ratio="9:16"]
[vaultstream id="VIDEO_ID" ttl="900" autoplay="on" primarycolor="#4f46e5"]
```

| Option         | Meaning                                |
| -------------- | -------------------------------------- |
| `id`           | Required. The video id from **Videos** |
| `player`       | A player profile id                    |
| `ttl`          | OTP lifetime in seconds, 30 to 86400   |
| `watermark`    | `on` or `off`, overriding the setting  |
| `ratio`        | `16:9` (default), `4:3`, `1:1`, `9:16` |
| `title`        | The iframe title for screen readers    |
| `autoplay`     | `on` starts muted playback             |
| `primarycolor` | Hex color for the controls             |
| `class`        | An extra CSS class on the wrapper      |

## Block

Insert the **%BRAND% video** block, paste the video id, and pick the profile, ratio and watermark
in the sidebar. It is a dynamic block: the post stores only these attributes, and the server
renders the player with a fresh OTP on every view, using the same code as the shortcode.

## Caching

An OTP is bound to the first viewer who plays it, so a cached page would fail for everyone else.
The plugin never caches OTPs and defines `DONOTCACHEPAGE` on pages it renders a video on, which the
common page-cache plugins respect. If your host or CDN caches at the edge, exclude those pages.

## Server mode

To keep the API secret off WordPress, choose **My own server endpoint**. The plugin then posts the
OTP request body (`ttl`, `player`, `whitelisthref`, `userId`, `name`, `email`, `annotate`) plus
`videoId` to your endpoint as JSON, with `Authorization: Bearer <token>` if you saved one in the
secret field. Your endpoint calls `POST %API_URL%/v1/videos/{videoId}/otp` with the API secret
and returns its answer, `{"otp": "...", "playbackInfo": "..."}`.

## Errors

Visitors see a neutral "can't be played right now" message. Users who can edit posts see the error
code and message, for example `not_configured` (no secret saved), `invalid_video_id`,
`video_not_found` or `network`.

## LMS plugins

LearnDash, LifterLMS, Tutor LMS, Sensei and other WordPress LMS plugins render shortcodes and blocks
in lessons, so the same shortcode works there, watermarked with the learner. For Moodle and other
LMSs, see [Moodle and LMS](/lms).
