=== Vaultstream Video ===
Contributors: vaultstream
Tags: video, drm, secure video, watermark, lms
Requires at least: 6.3
Tested up to: 6.7
Requires PHP: 8.1
Stable tag: 0.1.0
License: GPL-2.0-or-later
License URI: https://www.gnu.org/licenses/gpl-2.0.html

Embed protected Vaultstream videos with a shortcode or a block. Every page view gets a fresh one-time playback token, with the viewer's name and email as a watermark.

== Description ==

This plugin embeds videos hosted on Vaultstream without exposing your API secret to the browser.

* **Shortcode:** `[vaultstream id="VIDEO_ID"]` anywhere shortcodes run (posts, pages, LMS lessons).
* **Block:** the "Vaultstream video" block in the block editor. It is a dynamic block: the post stores only the video id and options, and the player is rendered on the server for each view.
* **One OTP per page view.** The plugin asks for a one-time playback token (OTP) every time the page renders and never caches it. It also asks page-cache plugins not to cache pages that contain a video.
* **Viewer watermark.** For signed-in users the OTP carries the WordPress display name, email and user ID, shown as a moving watermark (`{name}`, `{email}`, `{userId}`).
* **Site restriction.** Optionally adds your site's domain to each OTP so the video only plays here.

= Where OTPs come from =

1. **The API directly (default).** Paste an API key at the *OTP creator* level from Developers in the Vaultstream dashboard. It is stored in its own option with autoload off, is never printed back into any page, and is only sent server-to-server.
2. **Your own server endpoint.** If you would rather keep the secret off WordPress, point the plugin at an endpoint you run. It receives the OTP request body as JSON plus `videoId`, and must answer `{"otp": "...", "playbackInfo": "..."}`. An optional shared token is sent as `Authorization: Bearer`.

= External service =

This plugin connects to the Vaultstream API (`https://api.vaultstream.dev` by default, or the URL you set) to request playback tokens, and the player iframe loads from `https://player.vaultstream.dev`. The request includes the video id, the options you choose and, for signed-in viewers, their display name, email and user ID for the watermark. Nothing is sent for pages without a video.

== Installation ==

1. Zip the `vaultstream` folder (so the zip contains `vaultstream/vaultstream.php`) and upload it under Plugins > Add New > Upload Plugin, or copy the folder into `wp-content/plugins/`.
2. Activate **Vaultstream Video** under Plugins.
3. Open **Settings > Vaultstream** and paste an API key with the OTP creator permission (or choose "My own server endpoint").
4. Add `[vaultstream id="VIDEO_ID"]` to a post, or insert the "Vaultstream video" block.

== Frequently Asked Questions ==

= Which shortcode options are there? =

* `id` (required): the video id from the dashboard.
* `player`: a player profile id from Player studio.
* `ttl`: OTP lifetime in seconds (30 to 86400).
* `watermark`: `on` or `off`, overriding the setting.
* `ratio`: aspect ratio such as `16:9`, `4:3` or `9:16`.
* `title`: the iframe title for screen readers.
* `autoplay`: `on` to start muted playback.
* `primarycolor`: a hex color such as `#4f46e5`.
* `class`: an extra CSS class on the wrapper.

Example: `[vaultstream id="VIDEO_ID" player="3" watermark="off" ratio="4:3" title="Lesson 1"]`

= Does it work with page caches? =

The plugin defines `DONOTCACHEPAGE` on pages it renders a video on, which the common caching plugins respect. If your host caches at the edge, exclude those pages: a cached OTP is bound to the first viewer who plays it and fails for everyone else.

= Does it work with my LMS? =

Yes, anywhere WordPress renders shortcodes or blocks, including LearnDash, LifterLMS, Tutor LMS and Sensei lessons. The watermark uses the signed-in learner.

= What does a visitor see if something is wrong? =

Visitors see a neutral "can't be played right now" message. Users who can edit posts also see the error code and message, so you can fix the setting.

== Changelog ==

= 0.1.0 =
* First release: shortcode, dynamic block, settings page, API and server modes.

== Upgrade Notice ==

= 0.1.0 =
First release.
