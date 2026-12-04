---
slug: /captions-and-chapters
title: Captions and chapters
sidebar_label: Captions and chapters
---

# Captions and chapters

Caption tracks and chapters belong to a video. The player shows captions with a language menu and
a caption search, and draws chapters as markers on the seek bar and as a title in the control
bar. Both are served to each playback session; nothing needs to change in your embed code.

## Captions

### Adding a track

Upload an SRT or WebVTT file (up to 2 MB) as multipart form data to the video's files, with a key
at the `editor` level:

```bash
curl -X POST "%API_URL%/v1/videos/$VIDEO_ID/files" \
  -H "Authorization: Apisecret $API_SECRET" \
  -F kind=subtitle \
  -F language=en \
  -F label=English \
  -F file=@lesson-1.en.vtt
```

| Field      | Required | Notes                                                  |
| ---------- | -------- | ------------------------------------------------------ |
| `kind`     | yes      | `subtitle`                                             |
| `file`     | yes      | SRT or WebVTT. The format is detected from the content |
| `language` | yes      | A language tag like `en`, `hi` or `pt-BR`              |
| `label`    | no       | The name in the player's menu, up to 60 characters     |

The answer (`201`) describes the new track. Its id looks like `subtitle_4`.

- A video can have one track per language (`409 language_taken`) and up to 40 tracks
  (`409 too_many_tracks`).
- A file with no readable cues answers `400 invalid_captions`, and a file over 2 MB
  `400 file_too_large`.
- Adding a track sends the [`caption:uploaded`](/webhooks#events) webhook.

In the dashboard you can also write captions by hand in a cue editor, choose the default track,
turn tracks on and off, and, where automatic captions are enabled, generate an English track from
the audio. A generated track sends `caption:generated` when it is ready.

### Reading and removing tracks

| Request                                   | Level  | Answer                                                 |
| ----------------------------------------- | ------ | ------------------------------------------------------ |
| `GET /v1/videos/{id}/files`               | viewer | Posters and caption tracks                             |
| `GET /v1/videos/{id}/files/subtitle_4`    | viewer | One track, with its cues: `[{"start", "end", "text"}]` |
| `DELETE /v1/videos/{id}/files/subtitle_4` | editor | `204`; the track is gone from new sessions             |

A caption track in the list looks like this:

```json
{
  "id": "subtitle_4",
  "kind": "subtitle",
  "name": "English",
  "contentType": "text/vtt",
  "current": true,
  "language": "en",
  "source": "upload",
  "status": "ready",
  "enabled": true
}
```

`current` marks the default track. `source` is `upload`, `manual` (written in the dashboard) or
`ai` (generated), and `status` is `ready`, `processing` or `failed`.

### Choosing a track in the player

Viewers pick a track from the captions menu, and the player starts with the default track on.
Start with a particular language instead by adding `ccLanguage=en` to the
[player's address](/player-parameters). Caption colors and size are part of the player profile in
Player studio.

## Posters

The same files endpoint sets the poster image:

- multipart `kind=poster` with a JPG or PNG `file` (up to 5 MB, at least 160 by 90 pixels)
  uploads one (`201`);
- JSON `{"kind": "poster", "time": 12.5}` picks the frame at that second once the video is ready.
  It runs in the background, answers `202`, and ends with the `poster:uploaded` webhook.

The poster in use can't be deleted (`409 poster_in_use`); set another one first.

## Chapters

Chapters are a list of start times and titles. Replace the whole list with one request:

```bash
curl -X PUT "%API_URL%/v1/videos/$VIDEO_ID/chapters" \
  -H "Authorization: Apisecret $API_SECRET" \
  -H "Content-Type: application/json" \
  -d '{"chapters": [{"start": 0, "title": "Intro"}, {"start": 95.5, "title": "Setup"}, {"start": 410, "title": "First project"}]}'
```

- `start` is in seconds from the beginning, and must fall inside the video. Two chapters can't
  start at the same second.
- `title` is up to 100 characters.
- A video can have up to 200 chapters. An empty list clears them.
- The answer is the saved list, sorted by `start`. Saving sends the `video:updated` webhook.

`GET /v1/videos/{id}/chapters` reads them back. In the dashboard, the video's **Chapters** tab
edits the same list beside a preview player.

To jump to a chapter from your own page, use [`player.js`](/player-sdk):

```js
document
  .querySelectorAll('[data-chapter]')
  .forEach((link) =>
    link.addEventListener('click', () => player.seek(Number(link.dataset.chapter))),
  );
```
