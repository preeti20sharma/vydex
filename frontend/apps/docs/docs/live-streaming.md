---
slug: /live-streaming
title: Live streaming
sidebar_label: Live streaming
---

# Live streaming

Send a stream from OBS, vMix or any RTMP or SRT encoder, and your viewers watch it encrypted,
through the same OTP, domain restriction and watermark as your videos. While it plays they can
chat and answer polls and quizzes. Each broadcast can be recorded into your video library as an
encrypted video.

Live streaming needs a live plan or the free trial. Some settings need a higher live plan:

| Setting                         | Needs        |
| ------------------------------- | ------------ |
| DVR, recording to VOD, and chat | Live Starter |
| Low latency, polls and quizzes  | Live Growth  |

Without a live plan, the API answers `402 live_unavailable`. A setting your plan doesn't include
answers `402 plan_feature_unavailable`. When more viewers than your plan's concurrent-viewer limit
try to watch, new viewers get `403 viewer_limit`.

## Create a stream

Create a stream on the dashboard's **Live** page, or from your server:

```bash
curl -X POST 'https://api.example.com/v1/live' \
  -H 'Authorization: Apisecret <API_SECRET>' \
  -H 'Content-Type: application/json' \
  -H 'Idempotency-Key: 3f1c9a52-town-hall' \
  -d '{"title": "Town hall", "chatMode": "anonymous", "dvr": true, "record": true}'
```

The answer has the stream, its ingest settings, and `streamKey`. **The stream key is shown only
this once.** Paste it into your encoder now. If you lose it, rotate the key on the stream's
Overview tab; the old key stops working and the new one is shown once.

To list a stream before it starts, schedule it: pick a date and time in **Schedule stream**, or
send `scheduledAt`. Viewers who open it early see "This stream hasn't started yet". Start it
early with **Start now**, or [`POST /v1/live/{id}/start`](/api/start-live-stream).

## Connect OBS

1. Open **Settings**, then **Stream**. Set **Service** to **Custom**.
2. Paste the **RTMP server** from the stream's Overview tab into **Server**, for example
   `rtmp://ingest.example.com:1935/live`.
3. Paste the **stream key** into **Stream Key**. It looks like `{stream id}?key=lsk_…`.
4. In **Output**, switch to **Advanced** mode. Set the **keyframe interval to 2 s**, use x264 or
   your hardware encoder, and set the bitrate to 4,000 to 6,000 Kbps for 1080p30.
5. In **Audio**, use 48 kHz. AAC at 128 to 160 Kbps is plenty.
6. Click **Start Streaming**. Within a few seconds the stream's status turns **Live**.

**vMix** works the same way: in **Streaming Settings** pick **Custom RTMP Server**, paste the
server into **URL** and the key into **Stream Name or Key**.

**SRT.** Encoders that publish over SRT use the **SRT URL** instead. It carries the stream id and
key in `streamid`, so treat it like the key:

```text
srt://ingest.example.com:8890?streamid=publish:live/{id}:{id}:{key}&pkt_size=1316&latency=2000000
```

### Health

The Overview tab shows the encoder's health every 10 seconds: bitrate, frame rate, keyframe
interval, viewers and the peak, with a chart of the last 15 minutes. It warns about:

| Issue               | Meaning                                                    |
| ------------------- | ---------------------------------------------------------- |
| `no_data`           | The encoder is connected but sends nothing                 |
| `keyframe_interval` | Keyframes are more than 4 s apart; set the interval to 2 s |
| `low_fps`           | Under 20 frames per second                                 |
| `transcoder_slow`   | The server can't keep up; lower the resolution or bitrate  |

If the encoder drops, it can reconnect to the same broadcast within 2 minutes.

## Latency and DVR

| Latency mode | Segments | Viewers are behind the encoder by |
| ------------ | -------- | --------------------------------- |
| `normal`     | 4 s      | about 12 to 20 s                  |
| `low`        | 1 s      | about 3 to 6 s                    |

Low latency suits Q&A and auctions. Normal latency rebuffers less on weak connections.

**DVR** lets viewers pause and rewind. Pick a window from 1 minute to 4 hours (30 minutes by
default). With DVR on, the player shows a scrubber over the window and a **Go to live** button
when the viewer is behind. With DVR off, viewers always watch at the live edge.

Latency, DVR and recording can't change while the stream is live: the API answers
`409 stream_live`. Change them between broadcasts.

## Embed the stream

Embedding works exactly like a video. Your server asks for a one-time OTP, then puts it in the
player address:

```bash
curl -X POST 'https://api.example.com/v1/live/{id}/otp' \
  -H 'Authorization: Apisecret <API_SECRET>' \
  -H 'Content-Type: application/json' \
  -d '{"ttl": 300, "userId": "user-1042", "name": "Sam Viewer"}'
```

```html
<iframe
  src="https://player.example.com/v1/?otp={{otp}}&playbackInfo={{playbackInfo}}"
  allow="encrypted-media; autoplay; fullscreen; picture-in-picture"
  allowfullscreen
></iframe>
```

The request takes every [OTP option](/otp-and-policies), including `policyId`. The stream's own
domains, country and IP rules, watermark and player fill in whatever the request leaves out. The
Embed tab on the dashboard has the request in six languages.

The player knows it's playing a stream. It shows a **LIVE** badge (red at the live edge, grey with
**Go to live** when behind) and no duration. Before the stream starts, after it ends, or when the
viewer limit is reached, it says so instead of playing.

## Chat

| Mode            | Who can send                                                             |
| --------------- | ------------------------------------------------------------------------ |
| `anonymous`     | Every viewer, after picking a display name                               |
| `authenticated` | Viewers whose OTP has a `userId`, under the OTP's `name` (or the userId) |
| `off`           | Nobody; the player shows no chat                                         |

Messages are plain text, at most 300 characters. New viewers see the last 50 messages. Each viewer
can send about 20 messages a minute; **slow mode** adds a wait of up to 5 minutes between one
viewer's messages.

**Moderation.** The stream's **Chat** tab shows the conversation as it happens. From there you can:

- send messages as a moderator (they're tagged in the player);
- delete a message for everyone;
- mute a viewer for 5 minutes, 15 minutes, an hour, a day, or until you unmute them. A muted viewer
  can still watch and read. Mutes follow the viewer's userId, or their device, so reloading the page
  doesn't lift one;
- turn slow mode on or off, and clear the whole chat.

Moderating needs the **Manage live** permission (Owner, Admin and Uploader).

## Polls and quizzes

Write a poll or a quiz on the stream's **Polls and quizzes** tab. It is saved as a draft, and you
open it when you want answers:

1. **Draft.** Up to 6 answers. A quiz also marks the right one. Only drafts can be edited.
2. **Open.** The question pops up over the player. Each viewer answers once. Poll results update
   live for everyone; quiz results stay hidden from viewers.
3. **Closed.** No more answers.
4. **Revealed** (quizzes). Viewers see the results and the right answer, and whether they got it.

You see the results live on the dashboard at every step, for quizzes too.

## Recordings

With **Record to VOD** on, every broadcast is recorded. When it ends, the recording is joined into
one video in the **Live recordings** folder and goes through the normal video pipeline, so it plays
**encrypted, with your watermark**, like any other video. The stream's **Broadcasts** tab shows each
recording's status (`pending`, `processing`, `ready` or `failed`) and links to the video.

Recordings count toward your video plan's storage. Deleting a stream keeps its recordings. The
live segments themselves are deleted 24 hours after a broadcast ends.

## API

The [Live](/api/live) section of the API reference has the details.

| Endpoint                                             | Key level  | Does                                                        |
| ---------------------------------------------------- | ---------- | ----------------------------------------------------------- |
| [`POST /v1/live`](/api/create-live-stream)           | editor     | Create a stream; the answer has `streamKey`, shown once     |
| [`GET /v1/live/{id}`](/api/get-live-stream)          | viewer     | Status, settings, ingest (key masked), the latest broadcast |
| [`POST /v1/live/{id}/start`](/api/start-live-stream) | editor     | Make a scheduled or ended stream ready for the encoder      |
| [`POST /v1/live/{id}/stop`](/api/stop-live-stream)   | editor     | Disconnect the encoder and end the broadcast                |
| [`DELETE /v1/live/{id}`](/api/delete-live-stream)    | editor     | Delete the stream (`409 stream_live` while live)            |
| [`POST /v1/live/{id}/otp`](/api/create-live-otp)     | otpCreator | A viewer OTP                                                |

A player session for a stream that isn't live is refused with `409 stream_not_live`,
`stream_scheduled` or `stream_ended`. Sample streams (demo data) look live but have no video,
so their sessions and the dashboard preview answer `409 sample_stream`.

## Webhooks

| Event                  | Sent when                                    | Payload                                  |
| ---------------------- | -------------------------------------------- | ---------------------------------------- |
| `live:started`         | The encoder connected and the stream is live | The stream, plus `sessionId`             |
| `live:ended`           | The broadcast ended                          | The stream, plus `sessionId`             |
| `live:recording_ready` | A broadcast's recording can play as a video  | The stream, plus `sessionId` and `video` |

Subscribe to them on the dashboard's **Developers** page. See [Webhooks](/webhooks) for signing,
retries and replay.
