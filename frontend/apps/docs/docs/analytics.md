---
slug: /analytics
title: Analytics
sidebar_label: Analytics
---

# Analytics

%BRAND% counts every playback from the player's heartbeats: views, watch time, bandwidth,
devices, and the playbacks it refused. You can read the numbers in the dashboard, or fetch them
from your own server with the public API.

## Where the numbers come from

While a video plays, the player sends a heartbeat when playback starts, every 10 seconds while it
plays, and on pause, seek, end and error. When the page is hidden or closed, it sends the last one
as a beacon. Each heartbeat carries the position, the seconds actually played since the previous
one, the quality being played and some playback health figures.

| Term           | Meaning                                                                         |
| -------------- | ------------------------------------------------------------------------------- |
| **View**       | A playback a viewer started                                                     |
| **Viewer**     | A distinct `userId` from the OTP, or an IP address when the OTP had no `userId` |
| **Watch time** | Time actually played. Paused time and seeking don't count                       |
| **Completion** | A view that reached the end of the video                                        |
| **Bandwidth**  | Estimated from the bitrate played multiplied by the seconds watched             |

Days are UTC. A view counts on the day it started.

Pass a `userId` when you [mint OTPs](/otp-and-policies) to get per-viewer numbers and to make the
[piracy tracker](/piracy-protection) useful.

## In the dashboard

**Overview** shows the last 30 days at a glance: views, watch hours, bandwidth, storage and
blocked piracy attempts. Until your first viewer plays a video, the charts show sample data
marked **Sample**.

**Analytics** has one tab per question:

| Tab                   | What it shows                                                                                    |
| --------------------- | ------------------------------------------------------------------------------------------------ |
| Bandwidth and storage | A daily table and chart of bandwidth, storage and views                                          |
| Video usage           | Every video with views, viewers, watch time, completion rate and bandwidth                       |
| Views                 | Views, viewers, watch time and completions per day                                               |
| Per-video views       | One video's daily series, completion rate and a 5-second engagement heatmap                      |
| Watch-time tracking   | Watch time per `userId`, with the number of videos and when they last watched                    |
| Devices and browsers  | Views by device type, browser, operating system and country                                      |
| Blocked playback      | Playbacks refused, by reason (site not allowed, country, blocked viewer, concurrent limit, etc.) |

The filters at the top apply to every tab and are kept in the page address, so you can bookmark
or share a view:

| Filter     | Effect                                                         |
| ---------- | -------------------------------------------------------------- |
| Date range | The first and last day, up to 400 days apart                   |
| Folder     | Videos in a folder, subfolders included                        |
| Video      | One video                                                      |
| User ID    | One viewer, by the `userId` you passed when minting their OTPs |

The dashboard needs the **View analytics** permission (owners, admins and analysts have it).

### Plans

| Feature                                     | Available from |
| ------------------------------------------- | -------------- |
| Overview, bandwidth, videos, views, devices | Every plan     |
| Watch-time tracking (per viewer)            | Growth         |
| Blocked playback and the piracy tracker     | Growth         |
| Watch-time rules                            | Scale          |

A tab your plan doesn't include shows a blurred preview with sample data and a link to upgrade.

**History** depends on the plan: 30 days on Starter, 90 days on the trial and Growth, a year on
Scale, and longer on higher plans. A range that starts earlier is moved forward to the oldest day
your plan keeps, and the dashboard says so.

## From your server

Two endpoints return analytics to your own backend. Both need an API key at the `viewer` level or
higher. Both accept `start` and `end` (UTC dates, `YYYY-MM-DD`). The default is the last 30 days,
and a range can be at most 400 days long.

### One video

```bash
curl "%API_URL%/v1/analytics/videos/$VIDEO_ID?start=2026-11-05&end=2026-12-04" \
  -H "Authorization: Apisecret $API_SECRET"
```

```json
{
  "videoId": "5f1c0a9e2b7d4c3a8e6f1b2d",
  "title": "Why videos leak",
  "start": "2026-11-05",
  "end": "2026-12-04",
  "views": 412,
  "viewers": 188,
  "watchSeconds": 190440,
  "avgWatchSeconds": 462.2,
  "completionRate": 0.41,
  "bandwidthBytes": 52800000000,
  "daily": [{ "date": "2026-12-04", "views": 17, "watchSeconds": 7710 }],
  "heatmap": [
    { "start": 0, "views": 412 },
    { "start": 5, "views": 405 }
  ]
}
```

| Field             | Meaning                                                                                            |
| ----------------- | -------------------------------------------------------------------------------------------------- |
| `views`           | Playbacks started                                                                                  |
| `viewers`         | Distinct `userId`s, or IP addresses for viewers without one                                        |
| `watchSeconds`    | Seconds actually played                                                                            |
| `avgWatchSeconds` | Watch time per view                                                                                |
| `completionRate`  | Share of views that reached the end, 0 to 1                                                        |
| `bandwidthBytes`  | Estimated bytes delivered                                                                          |
| `daily`           | One entry per day in the range                                                                     |
| `heatmap`         | One entry per 5 seconds of the video: `start` is its first second, `views` how often it was played |

A video in another account, or one that doesn't exist, answers `404 video_not_found`.

### One viewer

```bash
curl "%API_URL%/v1/analytics/users/learner-123" \
  -H "Authorization: Apisecret $API_SECRET"
```

```json
{
  "userId": "learner-123",
  "start": "2026-11-05",
  "end": "2026-12-04",
  "views": 14,
  "watchSeconds": 8630,
  "lastSeen": "2026-12-03T18:22:41Z",
  "blocked": false,
  "videos": [
    {
      "videoId": "5f1c0a9e2b7d4c3a8e6f1b2d",
      "title": "Why videos leak",
      "views": 3,
      "watchSeconds": 2140,
      "lastSeen": "2026-12-03T18:22:41Z"
    }
  ]
}
```

`blocked` is true while playback is blocked for this `userId` (see
[piracy protection](/piracy-protection#blocking-viewers)). A `userId` with no playback in the range
answers `404 user_not_found`. This endpoint needs a plan with per-viewer watch time; on other plans it
answers `402 plan_feature_unavailable`.

### Errors

| Status | Code                       | When                                                   |
| ------ | -------------------------- | ------------------------------------------------------ |
| 400    | `invalid_date`             | A date is not `YYYY-MM-DD`                             |
| 400    | `invalid_range`            | `end` is before `start`, or the range is over 400 days |
| 402    | `plan_feature_unavailable` | Per-viewer analytics on a plan without them            |
| 404    | `video_not_found`          | No such video in your account                          |
| 404    | `user_not_found`           | No playback by this `userId` in the range              |
| 429    | `rate_limited`             | Too many requests; wait for `Retry-After`              |

The full schemas are in the [API reference](/api).
