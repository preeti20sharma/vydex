# Vaultstream

Secure video hosting with DRM, dynamic watermarking and piracy analytics.

`Vaultstream` is a placeholder name. The name, domain, emails and player global all come from
[brand.json](brand.json). The backend, the frontend packages and the docs read that one file. To rename the product, edit it and rebuild.

## Repository layout

```
backend/            Django 5.2 API, Celery workers, Channels, license service
  config/           settings (base, dev, test, prod, license), urls, asgi, celery
  apps/             core, accounts, videos, playback, license, live, analytics,
                    developers, billing, support
  workers/          Celery tasks by queue (media, packaging, captions, default)
frontend/           pnpm workspace
  apps/dashboard    Customer dashboard (Vite + React 19), served under /app
  apps/player       Embeddable player (Vite, 150 KB gzip budget excluding Shaka)
  apps/site         Marketing site (Next.js 15, static export)
  apps/docs         Developer docs (Docusaurus)
  packages/ui       Design tokens, MUI theme, Tailwind preset, components, Storybook
  packages/api-client   Typed client generated from the OpenAPI schema
  packages/player-sdk   postMessage protocol for host pages
infra/              Docker Compose, nginx, MediaMTX, ClickHouse init, Terraform (AWS)
.github/workflows/  CI
```

## Prerequisites

| Tool | Version | Notes |
| --- | --- | --- |
| Python | 3.12 | Backend |
| Node.js | 22 LTS | Frontend |
| pnpm | 10 (via Corepack) | `corepack enable` installs the version pinned in `frontend/package.json` |
| Docker + Compose | recent | Postgres, Redis, ClickHouse, MinIO, Mailpit, MediaMTX |
| make | optional | Shortcuts in the [Makefile](Makefile); plain commands are shown below |

## Quick start

### 1. Configuration

```bash
cp .env.example .env      # dev defaults match infra/docker-compose.yml
```

The backend reads `.env` from the repo root. [.env.example](.env.example) lists every variable, grouped and commented.
Payment and DRM-vendor keys are placeholders: no paid vendor has been chosen yet.

### 2. Data stores

```bash
docker compose -f infra/docker-compose.yml up -d postgres redis clickhouse minio minio-init mailpit
```

Without Docker, the backend still runs on SQLite if you delete `DATABASE_URL` from `.env`. Redis is still needed for the cache, Celery and websockets.

### 3. Backend

```bash
cd backend
python -m venv .venv
source .venv/bin/activate          # Windows PowerShell: .venv\Scripts\Activate.ps1
pip install -e ".[dev]"
python manage.py migrate
python manage.py analytics_migrate # ClickHouse analytics tables (nothing to do with the SQL store)
python manage.py seed_demo         # demo org + three users (see below)
uvicorn config.asgi:application --reload --port 8000
```

**No Docker, Postgres or Redis?** Use `config.settings.local` (SQLite in `backend/db.sqlite3`, in-memory cache, Celery tasks run inline, emails printed to the console, and analytics in SQL tables instead of ClickHouse). It is enough to sign in and click through the dashboard; uploads still need object storage and the media tools.

```powershell
$env:DJANGO_SETTINGS_MODULE = "config.settings.local"   # bash: export DJANGO_SETTINGS_MODULE=config.settings.local
python manage.py migrate
python manage.py seed_demo
uvicorn config.asgi:application --reload --port 8000
```

In a second terminal, start a worker (and `celery -A config beat -l info` if you need scheduled jobs):

```bash
celery -A config worker -l info -Q default,media,packaging,captions
```

### 4. Frontend

```bash
cd frontend
corepack enable
pnpm install
pnpm dev                           # dashboard, player, site and docs together
pnpm storybook                     # component library on :6006
```

### Everything in Docker

```bash
docker compose -f infra/docker-compose.yml up -d --build                     # backend stack
docker compose -f infra/docker-compose.yml --profile frontend up -d          # + dashboard and site
docker compose -f infra/docker-compose.yml --profile proxy up -d             # + nginx on :8080
docker compose -f infra/docker-compose.yml exec web python manage.py migrate             # the web container also runs it,
docker compose -f infra/docker-compose.yml exec web python manage.py analytics_migrate   # and this, when it starts
docker compose -f infra/docker-compose.yml exec web python manage.py seed_demo
```

## Demo accounts

`seed_demo` creates the organization **Demo Academy** with:

| Email | Role | Password |
| --- | --- | --- |
| demo@vaultstream.dev | Owner | `vaultstream-demo-2026` |
| uploader@vaultstream.dev | Uploader | `vaultstream-demo-2026` |
| analyst@vaultstream.dev | Analyst | `vaultstream-demo-2026` |

Demo Academy is on the Growth plan for a year and has one pending invitation (`new.editor@vaultstream.dev`, Admin). A second user, `trial@vaultstream.dev` (same password), owns **Tara's account**, which is on the free trial, so you can see the trial banner and limits. All demo addresses are already verified. Demo Academy also has a small library: nested folders, tags and seven videos covering every status, one of them in trash. These are records only, with no media files, so they have no posters and cannot be played. Upload a real file to see the pipeline. For playback, seeding also adds two player profiles, a watermark template, chapters and English captions on *Welcome to Demo Academy*, and an API key named **Demo server** (OTP creator level). The key's secret is printed once, the first time you run `seed_demo`; revoke it and make a new one in **Developers** if you lose it.

The command refuses to run when `DEBUG` is off unless you pass `--allow-production`.

## Local URLs

| Surface | URL |
| --- | --- |
| Marketing site | http://localhost:3000 |
| Docs | http://localhost:3001 |
| Dashboard | http://localhost:5173/app/ |
| Player | http://localhost:5174 |
| Storybook | http://localhost:6006 |
| API (dashboard) | http://localhost:8000/api/app/ |
| Public API | http://localhost:8000/v1/ (or the `api.` host set in `PUBLIC_API_HOST`) |
| API reference | http://localhost:8000/api/docs/ (Swagger), `/api/redoc/` |
| Django admin | http://localhost:8000/admin/ |
| Health | http://localhost:8000/healthz, `/readyz` |
| License service | http://localhost:8001 (Docker), or http://localhost:8000/license/ with `config.settings.local` |
| `player.js` | http://localhost:5174/v1/player.js |
| Mailpit | http://localhost:8025 |
| MinIO console | http://localhost:9001 |
| Flower | http://localhost:5555 |
| nginx (prod-like routing) | http://localhost:8080 |
| Live ingest | `rtmp://localhost:1935`, `srt://localhost:8890` |

## Common tasks

| Task | Command |
| --- | --- |
| Regenerate design tokens CSS after editing `packages/ui/src/tokens.ts` | `cd frontend && pnpm tokens` |
| Regenerate the OpenAPI schema | `cd backend && python manage.py spectacular --settings=config.settings.test --validate --file schema.yml` |
| Regenerate the public API reference | `cd backend && python manage.py spectacular --settings=config.settings.test --validate --custom-settings config.openapi.PUBLIC_SCHEMA_SETTINGS --file openapi-public.yml` |
| Regenerate the typed API client | `cd frontend && pnpm api:generate` |
| New migrations | `cd backend && python manage.py makemigrations` |
| Format everything | `make fmt` |
| Preview the built site | `cd frontend/apps/site && pnpm build && npx serve out` |

## Checks

CI ([.github/workflows/ci.yml](.github/workflows/ci.yml)) runs these on every push and pull request. Run them locally before you push:

```bash
# backend
cd backend
ruff check . && black --check . && mypy . && pytest --cov
python manage.py makemigrations --check --dry-run --settings=config.settings.test

# frontend
cd frontend
pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build && pnpm build-storybook
```

`make check` runs both. CI also migrates and seeds a real Postgres, runs `check --deploy` against the production settings, verifies that `schema.yml` and `openapi-public.yml` are current (a unit test checks this too), and builds the Docker images.

## Architecture notes

- **Tenancy.** Every customer-owned model extends `TenantModel`. Its default `objects` manager returns nothing unless an organization is active, so a missing scope fails closed. The active org is chosen by `ActiveOrganizationMiddleware`: the `X-Organization` header first, then the session, then the user's oldest membership. Saving a row into a different org raises `CrossTenantAccessError`, and the API answers 404.
- **Roles.** Owner, Admin, Uploader, Analyst and Billing map to capabilities in `apps/core/roles.py`. Views declare `permission_classes = [requires(Capability.X)]`.
- **Surfaces.** `/api/app/` is the session-authenticated dashboard API. `/v1/` (or the root of `PUBLIC_API_HOST`) is the public API-key API. The license service runs as its own process with minimal settings (`config.settings.license`).
- **Errors.** Every API error has the shape `{code, message, details}`.
- **Styling.** `tokens.ts` is the source of truth. It generates `tokens.css`, which feeds both the MUI theme (CSS variables) and the Tailwind `@theme`. CSS layers are ordered `theme, base, mui, components, utilities`, so Tailwind utilities can override MUI styles. Dark mode is a `.dark` class shared by MUI and Tailwind.

## Authentication and organizations

Sign-in is [django-allauth](https://docs.allauth.org/) in headless mode. The dashboard calls its JSON API at `/api/auth/browser/v1/` (session cookie plus CSRF); allauth's own pages are switched off. The dashboard pages live under `/app/auth/` (login, signup, verify email, two-factor, forgot and reset password, OAuth callback) and `/app/invite/{token}`.

- **Signup** asks for name, email, password (at least 10 characters, checked by Django's validators and hashed with Argon2) and the terms checkbox. Set `SIGNUP_OPEN=false` to make signups invitation-only.
- **Email verification** is mandatory and uses an 8-character code (`ABCD-EFGH`) rather than a link, so the person can request a new code while their sign-in is still pending. Locally, the email lands in Mailpit (http://localhost:8025).
- **Google and Microsoft** sign-in need your own OAuth apps, which are free. Set `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` and `MICROSOFT_CLIENT_ID`/`MICROSOFT_CLIENT_SECRET` (plus `MICROSOFT_TENANT_ID`, default `common`). Register the redirect URIs `{API origin}/api/auth/accounts/google/login/callback/` and `{API origin}/api/auth/accounts/microsoft/login/callback/`. In local development the dashboard proxies `/api` through Vite, so the origin is `http://localhost:5173`. Buttons for providers without a client id are shown disabled.
- **Two-factor** is TOTP (any authenticator app) plus single-use recovery codes, from `allauth.mfa`. It is set up under Settings, Sign-in and security. Turning it on or off, regenerating codes and changing the password ask for the password (or a code) again.
- **Brute force.** django-axes locks an email and IP pair for 30 minutes after 5 failed sign-ins; the API answers 429 `{"code": "locked_out"}`. allauth also rate-limits logins, signups, code requests and resets per IP and per key.
- **Organizations and the trial.** Each new signup gets an organization named after them ("Ada's account") and a free trial whose terms come from the `trial` block of [plans.json](plans.json): 30 days, 5 GB of bandwidth, 10 GB of storage, up to 4 videos, 3 team seats, and every feature except FairPlay. A person gets one trial: organizations they create later start without a plan. Lapsed trials are marked expired by the `expire_plans` Celery beat task. The sidebar meters show live storage and video counts; bandwidth reads zero until metering arrives with analytics and billing.
- **Team.** Owners and admins invite people by email under Team. An invitation link is valid for 7 days and only the address it was sent to can accept it. Someone without an account who opens the link signs up straight into that organization, without a trial. Members and pending invitations both use a seat. An organization always keeps at least one owner, and only owners can make or change owners. Roles and their capabilities are listed on the Team page and in `apps/core/roles.py`.

## Video library and processing

**Uploads.** The dashboard uploads files straight to object storage with S3 multipart uploads (Uppy). Django never handles the file bytes, but it authorizes every step: it creates the multipart upload, signs each part URL, lists the parts already stored so an interrupted upload can resume, then completes or aborts the upload. Parts are at least 8 MiB. Plan limits are checked when an upload starts and again when it completes. A refusal returns 402 with code `plan_inactive`, `video_limit` or `storage_limit`, and the dashboard shows the message. You can also import from a public URL, which a worker fetches. That fetch accepts only `http` and `https` on ports 80, 443 or above 1023. Every resolved address must be public, and the address is checked again after connecting. It follows at most five redirects and caps the size at what the plan has left. `IMPORT_ALLOW_PRIVATE_NETWORKS=true` lifts the address rule, for local testing only. Dropbox, Google Drive, Vimeo and S3-bucket imports are listed as "needs setup" because each needs its own OAuth app or credentials.

**Storage layout.**

| Bucket | Keys |
| --- | --- |
| `S3_BUCKET_SOURCE` | `orgs/{org}/videos/{pk}/v{version}/source.{ext}` (the original) and `work/{pk}/v{version}/` (intermediate renditions, deleted when processing ends) |
| `S3_BUCKET_MEDIA` | `orgs/{org}/videos/{pk}/v{version}/` + `hls/`, `dash/`, `posters/`, `sprites/` |

Keys use the database id and a version number, not the public video ID. As a result, Swap IDs moves no files, and a retried or replaced job never overwrites the files a player is using.

**Pipeline.** The pipeline is a Celery chord on the `media` and `packaging` queues:

1. `probe` reads the source with ffprobe and plans the rendition ladder: 240p, 360p, 480p, 720p, 1080p, 1440p and 2160p, stopping at the source's own size. The output keeps the aspect ratio and rotation. A file with no playable video fails at once (`unsupported_source`).
2. These tasks run in parallel:
   - one `transcode_rendition` per rung (H.264, two-pass by default with `TRANSCODE_MODE=crf` for faster local runs, a keyframe every 2 seconds);
   - `transcode_audio` (AAC);
   - `thumbnails`, which makes a poster in three widths plus seek-preview sprite sheets with a WebVTT index.
3. `package` builds both delivery formats (below), then `finalize` deletes the work files, totals the storage and marks the video Ready.

Each task reports its progress. The tasks' progress is combined and pushed to the dashboard over `/ws/notifications/`, at most once a second per task. When a tool fails the video is marked Failed (`processing_failed`) and the drawer offers Retry. Tasks check that the video still exists, is not in trash and is on the same version before they run, so stale work stops by itself. The `worker-media` Docker image ships FFmpeg 7 and Shaka Packager. To run the media worker outside Docker, put `ffmpeg`, `ffprobe` and `packager` on the PATH, or point `FFMPEG_BIN`, `FFPROBE_BIN` and `SHAKA_PACKAGER_BIN` at them.

**Packaging and encryption.** Every video gets two packages, each with its own random 128-bit content key:

- **HLS** uses MPEG-TS segments encrypted with AES-128 by FFmpeg's HLS muxer, for Safari and iOS. Shaka Packager has no whole-segment AES-128 mode, which is why FFmpeg packages HLS.
- **DASH** uses CMAF segments with CENC, signalled as ClearKey and packaged by Shaka Packager, for every browser with Media Source Extensions.

Segments are 4 seconds. Content keys exist only in Postgres (`license.ContentKey`), wrapped with `FIELD_ENCRYPTION_KEY` (Fernet) or AWS KMS (`KMS_KEY_ID`). They are never written to a bucket. The HLS key URI points at `{LICENSE_URL}/v1/keys/{kid}`, which the license service serves only to a live playback session (see [Secure playback](#secure-playback)). `check --deploy` fails if neither key setting is configured (`license.E001`) or if the Fernet key is invalid (`license.E002`). Storage counts the source and both packages. Widevine, FairPlay and PlayReady come with the multi-DRM adapter in Phase 11.

**Library.**
- **Folders** nest up to 8 levels.
- **Tags:** up to 20 per video.
- **Search** matches title, video ID or file name. Filters cover status, folder, tag and upload date, and you can sort by date, name or size.
- **Views:** grid or list. The list supports bulk move, tag, untag and trash.
- **Trash** keeps a video for 7 days. Then the hourly `purge_trash` task deletes it with its files. That task also clears uploads abandoned for more than 2 days. A video in trash still counts toward storage, and restoring it checks the plan's limits.
- **Video drawer** (`/app/videos?video={id}`): title and description save when you leave the field, while trash, delete forever and Swap IDs ask for confirmation first. A poster can be uploaded (JPEG or PNG, up to 5 MB) or picked from a frame.

**Local uploads.** With Docker, uploads go to MinIO. The browser gets presigned URLs for `localhost:9000` through `AWS_S3_PUBLIC_ENDPOINT_URL`, and `minio-init` applies the CORS rules in [infra/minio/cors.json](infra/minio/cors.json). The pipeline test `apps/videos/tests/test_pipeline_real.py` runs the real tools end to end against an in-process S3. It then decrypts an HLS segment and checks the DASH key id. It runs in CI and is skipped where the binaries are missing.

## Secure playback

**Flow.**

1. **Your server asks for an OTP** for each page view: `POST /v1/videos/{videoId}/otp` with `Authorization: Apisecret <key>` (an API key at the *OTP creator* level or higher). It answers `{otp, playbackInfo}`. Optional body fields:

   | Field | Meaning |
   | --- | --- |
   | `ttl` | Seconds the OTP can start playback, 30 to 604800 (default `OTP_DEFAULT_TTL`, 300) |
   | `annotate` | Watermark layers, a list or JSON string (below) |
   | `watermarkTemplateId` | Use a saved watermark template instead |
   | `whitelisthref` | Sites that may embed it: `"example.com, *.example.org"` or a list |
   | `ipGeo` | `{"allow": ["IN"], "block": ["FR"], "except": ["10.0.0.0/8"], "ips": ["203.0.113.0/24"]}` |
   | `userId`, `name`, `email` | Viewer details for watermark variables |
   | `player` | Player profile id |
   | `policyId` | Apply a saved [security policy](#security-policies); the fields you send win over it |

   `offline.allowed: true` is refused with `offline_unavailable` until Phase 11.
2. **The page embeds the player**: `<iframe src="{PLAYER_URL}/v1/?otp=...&playbackInfo=..." allow="encrypted-media; autoplay; fullscreen; picture-in-picture" allowfullscreen>`. Display options: `primaryColor`, `ccLanguage`, `autoplay=1` (starts muted), `controls=on|off|native`, `loop`, `litemode`, `t` (start second), `speed`, `player=<profile id>`.
3. **The player starts a session**: `POST /v1/playback/session` with the OTP and the embedding page's origin (`location.ancestorOrigins`, else `document.referrer`). The server checks, in order:
   - the OTP is valid and matches `playbackInfo`;
   - the video is ready and not in trash;
   - the plan is in force;
   - the site, IP and country rules pass;
   - a dynamic OTP is not already bound to another viewer.

   It answers with a session token (6 hours, `PLAYBACK_SESSION_TTL`) and everything the player needs:
   - the manifests;
   - the license URLs;
   - the poster and seek thumbnails;
   - caption tracks and chapters;
   - the player theme;
   - the watermark, with its variables filled in.
4. **Keys.** For DASH, Shaka sends a ClearKey license request to `POST {LICENSE_URL}/v1/clearkey`. For HLS it fetches `GET {LICENSE_URL}/v1/keys/{kid}`. Both requests carry the session token, as `Authorization: Bearer` or `?session=`. A key is released only for the session's own video version, while the video is alive and the plan is in force.

**OTPs.** Only SHA-256 hashes of OTPs are stored.
- **Dynamic OTPs** live in the cache. The first session binds one to that viewer's IP address and browser, so a copied embed code fails elsewhere with `otp_reused`.
- **Quick embed links** are static OTPs made in the dashboard. They last 7 days by default and up to a year. Any number of viewers can share one, and you can revoke it.

`playbackInfo` is an HMAC-signed `{videoId}` (`PLAYBACK_INFO_SIGNING_KEY`).

**Site, IP and country rules.**
- **Domains:** `example.com` matches the domain and `www.`; `*.example.com` matches subdomains only. A rule set with no identifiable page fails closed (`domain_unknown`).
- **Countries** come from the header named in `GEOIP_COUNTRY_HEADER` (for example `CloudFront-Viewer-Country`). Country rules fail closed when that header is missing (`country_unknown`).
- **Client IPs** come from `X-Forwarded-For`, trusting `TRUSTED_PROXY_COUNT` proxies (production default 1). Set this to match your load balancers, or IP rules can be spoofed.

**Delivery.**
- **Proxy mode** is the default and needs no CDN. The API serves manifests at `/v1/playback/media/{session}/...` and adds the session to HLS key URIs, so Safari's native HLS works too. Segments, sprites and posters answer with a 2-minute redirect to a presigned storage URL. The media bucket needs CORS `GET` from any origin ([infra/minio/cors-media.json](infra/minio/cors-media.json)).
- **CDN mode** turns on when `CDN_BASE_URL`, `CLOUDFRONT_KEY_PAIR_ID` and `CLOUDFRONT_PRIVATE_KEY` are all set. The session then carries a CloudFront custom-policy signature for the video's folder, and the player adds it to every CDN request.

**Player** ([frontend/apps/player](frontend/apps/player)). The player is React with custom controls on Shaka Player, and Shaka loads on demand.
- **Formats:** it plays DASH with ClearKey where the browser supports it, otherwise HLS with AES-128.
- **Controls:** play button shapes, skip buttons, speed, quality, captions, PiP, AirPlay, full screen and a settings menu.
- **Seek bar:** thumbnails and chapter markers.
- **Captions:** styled captions and caption search.
- **Other:** keyboard shortcuts, resume prompt, logo, end screen, and error states that say what went wrong.
- **Watermark:** drawn on a canvas inside a closed shadow root. Moving layers jump to a new place every interval. If the overlay is removed or hidden, it is rebuilt at once, and repeated tampering stops playback.
- **Size:** the app is about 84 KB gzipped, against a 150 KB budget that `pnpm build` enforces. Shaka is a separate chunk of about 250 KB.
- **Demo mode:** `?demo=1` plays a fake timeline with no video. The dashboard uses it to preview themes and watermarks over `postMessage`.

**`player.js`** ([frontend/packages/player-sdk](frontend/packages/player-sdk)) is about 2 KB gzipped and is served at `{PLAYER_URL}/v1/player.js`.

```html
<script src="https://player.example.com/v1/player.js"></script>
<script>
  const player = Vaultstream.getInstance(document.querySelector('iframe'));
  player.on('ready', ({ duration }) => console.log('ready', duration));
  player.on('timeupdate', ({ currentTime }) => console.log(currentTime));
  player.play(); // queued until ready; also pause(), seek(s), setSpeed(r), setQuality(720 | 'auto')
  player.getCurrentTime().then(console.log); // and getDuration()
</script>
```

- **Events:** `ready`, `play`, `pause`, `timeupdate`, `ended`, `error`, `qualitychange`.
- **Origin checks:** messages go only to the iframe's origin, and events are accepted only from that origin and window.
- **Global name:** the global (`Vaultstream` today) comes from `playerGlobal` in [brand.json](brand.json).

**Watermark layers.** Up to 5 layers. Each layer is either `{"type": "moving", "text", "color": "#RRGGBB", "opacity": 0.05-1, "size": 8-72, "interval": ms, "skip": ms}` or `{"type": "static", ..., "x": 0-1, "y": 0-1}`. The OTP API also accepts the common `annotate` format: `rtext`/`text`, `alpha`, colors as `0xRRGGBB`, and numbers as strings. Text can use `{name}`, `{email}`, `{userId}`, `{ip}` and `{date}`.

**Captions and chapters.**
- **Caption tracks** come from SRT or WebVTT uploads (up to 2 MB) or are written in the dashboard. Each video can have one track per language and one default track. The API serves them to a session as WebVTT and escapes the text.
- **Automatic captions** use [faster-whisper](https://github.com/SYSTRAN/faster-whisper), which is open source and runs on our own `worker-captions` image, so no paid service is involved. They are off by default. To turn them on, set `CAPTIONS_ENABLED=true` and run `docker compose --profile captions up`.
- **Chapters:** up to 200 per video. The player shows them on the seek bar and in the control bar.

**In the dashboard.**
- **Embed** (a video's card or drawer, then **Embed codes**): ready-to-paste code for WordPress, your own backend (OTP requests in cURL, Node.js, Python, PHP, Java and C#, then the iframe and `player.js`), apps, Moodle, React and other sites. The **Quick embed** tab makes and revokes static links with their own site, country and watermark rules and a live preview.
- **Player studio** (`/player-studio`): player profiles (colors, controls, skip and speed options, caption style, logo, end screen) and saved watermark templates. Both have a live preview, which runs the player in demo mode.
- **Developers** (`/developers`, tabs via `?tab=`):
  - **API keys:** a key's secret is shown once; includes a rotation guide.
  - **Webhooks:** endpoint health (failing and auto-disabled states, with re-enable), an event picker, and test events with the result inline. The signing secret is shown once, and again after rotation, with a 24-hour overlap. Verification snippets are included. A **delivery log** filters by endpoint, status and event; its drawer shows the payload, response, attempts and next attempt, with Retry and Replay.
  - **Policies:** reusable OTP rules with a watermark builder or template, a player picker, and the `policyId` merge rules. Read-only without *Manage security*.
  - **Usage:** a 30-day chart of requests, errors and 429s, and a per-key table with sparklines.
- **Video drawer:** the **Subtitles** tab uploads, edits and (when enabled) generates caption tracks. The **Chapters** tab edits chapters.

**Not in this phase.** These are not included yet:
- Widevine, FairPlay and PlayReady. They need a licensed multi-DRM vendor, which is a paid service that hasn't been chosen. `apps/license/providers.py` has the `DrmProvider` interface ready for one.
- The player does not send heartbeats yet, and the dashboard has no analytics, piracy or security pages yet (Phase 7, frontend). The backend for them is in [Analytics and piracy](#analytics-and-piracy).

**Testing playback locally.** The seeded videos have no media files, so the session answers `video_unavailable` for them. To play a real video, upload one with Docker running, or run the media tools locally. `apps/videos/tests/test_pipeline_real.py` then packages a real clip and plays it through the OTP, session, media proxy and license endpoints, checking that the key the license service releases decrypts the stream. It runs in CI.

## Public API

The public REST API lives at `/v1/` (or the root of `PUBLIC_API_HOST`). Call it from your server, never from a browser. The full reference, with request and response examples, is [backend/openapi-public.yml](backend/openapi-public.yml), served live at `/v1/openapi.json`. The docs site renders it under `/api`.

**Authentication.** Send an API key from **Developers** in the dashboard as `Authorization: Apisecret <key>`. A key belongs to one organization, and another organization's objects answer 404. Each key has a level, and each level includes the ones before it:

| Level | Can |
| --- | --- |
| `viewer` | Read videos, folders, tags, files, params, policies, webhooks and analytics |
| `otpCreator` | Also mint playback OTPs |
| `uploader` | Also upload and import videos |
| `editor` | Also edit and delete videos, folders, files, policies and webhooks |

The audit log records changes made with a key and adds the key's prefix to the entry.

**Rate limits.** Each key has a token bucket per scope, kept in Redis by an atomic Lua script. Without Redis it falls back to a per-process bucket.
- **Default scope:** 120 requests at once, refilled at 600 a minute (`API_RATE_BURST`, `API_RATE_PER_MINUTE`).
- **OTP scope:** OTPs have their own bucket of 1,000 at once, refilled at 6,000 a minute.
- **Headers:** every response carries `X-RateLimit-Limit` (the bucket size), `X-RateLimit-Remaining` and `X-RateLimit-Reset` (seconds until the bucket is full).
- **Over the limit:** the API answers `429 rate_limited` with `Retry-After` in seconds.

**Idempotency.** These requests accept an `Idempotency-Key` header of up to 255 characters: `PUT /videos`, `PUT /videos/importUrl`, `POST /videos/{id}/files`, `POST /folders`, `POST /policy` and `POST /hooks`.
- **Retries:** a retry with the same key within 24 hours returns the first response with `Idempotent-Replayed: true`.
- **Same key, different request:** a different method, path or body answers `422 idempotency_mismatch`.
- **Still running:** a retry while the first request is still running answers `409 idempotency_in_progress`.
- **Server errors:** 5xx responses are not stored, so they can be retried.
- **Scope:** keys are scoped to the API key and stored in the cache.

**Errors.** Every error is JSON with a stable `code` and a readable `message`, for example `{"code": "video_not_found", "message": "No video with this id."}`. Validation errors (`code: invalid`) add `details` per field. Plan limits answer 402.

**Usage.** Requests, errors (4xx and 5xx, 429s included) and 429s are counted per key per day. **Developers** charts the last 30 days from `GET /api/app/developers/usage/`.

**Endpoints.** Paths are relative to `/v1`.

| Method and path | Level | Does |
| --- | --- | --- |
| `GET /videos` | viewer | List videos, newest first: `q`, `folderId` (or `root`), `tag`, `status` (comma-separated), `page`, `limit` (up to 100). Answers `{count, page, limit, rows}` |
| `PUT /videos` | uploader | Create a video and its S3 multipart upload policy (`{video, upload: {uploadId, partSize, partCount, expiresIn, parts: [{partNumber, url}], completeUrl}}`) |
| `POST /videos/{id}/uploaded` | uploader | Complete the upload with the parts' ETags (or no body) and start processing |
| `PUT /videos/importUrl` | uploader | Import from a public http(s) URL |
| `DELETE /videos?ids=a,b` | editor | Move up to 100 videos to the trash. Answers `{count}` |
| `GET /videos/{id}` | viewer | One video |
| `POST /videos/{id}` | editor | Change only the fields sent: `title`, `description`, `folderId`, `tags` |
| `PUT /videos/{id}` | editor | Replace those fields. Fields left out are reset |
| `GET`, `PUT /videos/{id}/chapters` | viewer, editor | Read or replace chapters (`{chapters: [{start, title}]}`) |
| `GET /videos/{id}/files` | viewer | Posters and caption tracks |
| `POST /videos/{id}/files` | editor | Upload a poster or caption track (multipart), or pick a poster frame (`{"kind": "poster", "time": 12.5}`, 202) |
| `GET`, `DELETE /videos/{id}/files/{fileId}` | viewer, editor | One file (caption tracks include their cues), or delete it. `fileId` is `poster_<n>` or `subtitle_<n>` |
| `GET`, `POST /videos/{id}/params` | viewer, editor | Your own key/value metadata. POST merges, and `null` removes a key |
| `GET /videos/tags` | viewer | Tags with video counts |
| `POST`, `PUT /videos/tags` | editor | Add tags to videos, or replace their tags (`{videos, tags}`) |
| `GET`, `POST /folders` | viewer, editor | List folders (`?parentId=`, or `root`), or create one |
| `GET`, `PUT`, `DELETE /folders/{id}` | viewer, editor, editor | Get, rename or move, or delete an empty folder |
| `POST /videos/{id}/otp` | otpCreator | Mint a playback OTP ([Secure playback](#secure-playback)) |
| `GET`, `POST /policy` | viewer, editor | List or create security policies |
| `GET`, `PUT`, `DELETE /policy/{id}` | viewer, editor, editor | Get, update (only the fields sent), or delete a policy |
| `GET`, `POST /hooks` | viewer, editor | List webhooks, or register one (the response includes its `secret`, shown once) |
| `DELETE /hooks?id=` | editor | Delete a webhook |
| `GET /analytics/videos/{id}` | viewer | Views, viewers, watch time, completion rate, estimated bandwidth, a daily series and a 5-second heatmap. `start`, `end` (UTC days; default the last 30) |
| `GET /analytics/users/{userId}` | viewer | Watch time per video for one OTP `userId`, and whether it is blocked. Same range. Needs per-viewer analytics in the plan (402 otherwise), and answers 404 for a userId with no playback |

### Security policies

A policy is a named, reusable set of OTP rules: `ttl`, `whitelisthref` (domains), `ipGeo`, a watermark (`annotate` layers or `watermarkTemplateId`, not both), `player`, and `offline`, which stays `{"allowed": false}` until Phase 11. Manage policies with `/v1/policy`, or in the dashboard at `/api/app/policies/` (reading needs view rights, changes need *Manage security*). Pass `policyId` in an OTP request to apply one.

**How a policy merges into an OTP request.** The policy fills in what the request leaves out. Any field the request sends wins, whole, over the policy's value:

| OTP request field | Policy field | Rule |
| --- | --- | --- |
| `ttl` | `ttl` | Request, else policy, else `OTP_DEFAULT_TTL` |
| `whitelisthref` | domains | The request's list replaces the policy's |
| `ipGeo` | IP and country rules | The request's object replaces the policy's (not merged key by key) |
| `annotate` or `watermarkTemplateId` | watermark layers or template | Either request field replaces the policy's watermark |
| `player` | player profile | Request, else policy |
| `offline` | `offline` | Always refused until Phase 11 |

"Sends" means present and not null. An empty string or list counts as sent, so `"whitelisthref": ""` drops the policy's domain rule for that OTP. Viewer fields (`userId`, `name`, `email`) never come from a policy. An unknown policy, or another organization's, answers `404 policy_not_found`. The OTP records the policy id it used.

### Webhooks

Register up to 20 endpoints per organization with `POST /v1/hooks` or in the dashboard (`/api/app/developers/webhooks/`, which needs *Manage developers*). Each endpoint subscribes to some of these events:

| Event | When |
| --- | --- |
| `video:uploaded` | The upload or import is complete and the video is queued |
| `video:processing` | Transcoding started |
| `video:ready` | The video can be played |
| `video:error` | Processing failed (`error.code`, `error.message`) |
| `video:updated` | Title, description, folder, tags, chapters or params changed |
| `video:deleted` | The video was moved to the trash or deleted |
| `poster:uploaded` | A poster was uploaded or picked from a frame |
| `caption:uploaded` | A caption track was uploaded or written |
| `caption:generated` | An automatic caption track is ready |
| `live:started`, `live:ended`, `live:recording_ready` | Live streams (defined now, emitted from Phase 8) |
| `security:blocked` | A playback was refused as piracy evidence (`kind: "session"`: off-whitelist site, reused OTP, blocked viewer, concurrent limit), or a userId or IP was blocked (`kind: "entity"`). See [Analytics and piracy](#analytics-and-piracy) |

**Payload.** Each delivery is a JSON `POST`: `{"hookId": 7, "event": "video:ready", "time": 1767225600, "payload": {...}}`. Video events carry the same object as `GET /v1/videos/{id}`, and caption events add `caption: {id, language, label, source, status}`. Video events go out only after the database change commits.

**Signing.** Deliveries are signed with the [Standard Webhooks](https://www.standardwebhooks.com) scheme. The headers are `webhook-id`, `webhook-timestamp` and `webhook-signature`, which holds space-separated `v1,<base64 HMAC-SHA256>` of `{webhook-id}.{webhook-timestamp}.{raw body}`. The HMAC key is the base64-decoded part of the secret after `whsec_`.
- **The secret** is shown once, when the endpoint is created.
- **Rotating** the secret in the dashboard signs with both the new and the old secret for 24 hours.
- **Your endpoint** should reject timestamps more than 5 minutes old, and ignore a `webhook-id` it has already handled.

Python:

```python
import base64, hashlib, hmac, time

def verify(secret: str, headers, body: bytes) -> bool:
    msg_id, timestamp = headers["webhook-id"], headers["webhook-timestamp"]
    if abs(time.time() - int(timestamp)) > 5 * 60:
        return False  # too old, or from the future: a possible replay
    key = base64.b64decode(secret.removeprefix("whsec_"))
    signed = f"{msg_id}.{timestamp}.".encode() + body
    expected = base64.b64encode(hmac.new(key, signed, hashlib.sha256).digest()).decode()
    return any(
        hmac.compare_digest(expected, part.split(",", 1)[1])
        for part in headers["webhook-signature"].split()
        if part.startswith("v1,")
    )
```

Node.js (pass the raw request body, not re-serialized JSON):

```js
import crypto from 'node:crypto';

export function verify(secret, headers, rawBody) {
  const id = headers['webhook-id'];
  const timestamp = headers['webhook-timestamp'];
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 5 * 60) return false;
  const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
  const expected = crypto.createHmac('sha256', key).update(`${id}.${timestamp}.`).update(rawBody).digest();
  return headers['webhook-signature'].split(' ').some((part) => {
    const [version, signature] = part.split(',');
    if (version !== 'v1' || !signature) return false;
    const given = Buffer.from(signature, 'base64');
    return given.length === expected.length && crypto.timingSafeEqual(given, expected);
  });
}
```

**Delivery.** A Celery task on the default queue sends each delivery.
- **Timeouts and redirects:** it waits 10 seconds (`WEBHOOK_TIMEOUT`) and does not follow redirects.
- **Success:** any 2xx answer.
- **Allowed URLs:** https only. Plain http is allowed only for `localhost` while `DEBUG` is on.
- **Private networks:** URLs that resolve to private, loopback or link-local addresses are refused when you save them. The address is checked again at connect time, which defeats DNS rebinding.
- **Retries:** failures are retried with exponential backoff (30 seconds, doubling, at most 6 hours apart) for 24 hours. The `retry_failed_webhooks` Beat task queues them.
- **Auto-disable:** an endpoint that has failed for 5 days, with at least 15 failures in a row, is turned off and the audit log records it (`WEBHOOK_AUTO_DISABLE_DAYS`, `WEBHOOK_AUTO_DISABLE_MIN_FAILURES`).

**In the dashboard API** (`/api/app/developers/`):
- **Endpoints:** CRUD, a test event, and secret rotation.
- **Delivery log:** filter it by `webhook`, `status` and `event`, with the request payload and the response (status, first 2 KB of the body, time taken).
- **Retry and replay:** a failed delivery can be retried, and any delivery can be replayed as a new message.

## Analytics and piracy

**Event store.** Playback and security events go to the store that `ANALYTICS_STORE` names:
- **`clickhouse`** (Docker and production): raw `playback_events` and `security_events` tables, plus three rollups that materialized views keep up to date (`video_daily`, `user_watch_daily`, `video_heatmap`). The schema is a list of versioned migrations in `apps/analytics/store/clickhouse_schema.py`. `python manage.py analytics_migrate` applies the missing ones and changes nothing when run again (`--list` shows them). The `web` container runs it on start.
- **`sql`** (the default in `config.settings.local` and in tests): the same events as Django tables in your database, added up with the ORM. That is fine for development volumes, and `manage.py migrate` is all it needs.

Both stores answer the same questions. `apps/analytics/tests/test_store_contract.py` runs one suite against each. The ClickHouse half skips when no server answers on `CLICKHOUSE_HOST`; CI runs it against a ClickHouse service container.

**Ingest.**
- **Heartbeats:** the player posts `POST /v1/playback/heartbeat` every 10 seconds (`ANALYTICS_HEARTBEAT_INTERVAL`), and on start, pause, seek, end and error. The body is `{sessionToken, event, position, watchedSeconds, rendition: {height, bitrate}, bufferSeconds, droppedFrames, error: {code, message}, signals: {webdriver, headless, devtools, encryptedMedia, visibility}}`. The token may come as `Authorization: Bearer` instead, and JSON sent as `text/plain` is accepted, so `navigator.sendBeacon` works when the page closes.
- **What the server trusts:** the session token decides the organization, video and viewer; the body can't change them. `watchedSeconds` is capped at the time since the previous heartbeat plus 2 seconds, and at 30. Each session has its own token bucket (`HEARTBEAT_RATE_PER_MINUTE`, `HEARTBEAT_RATE_BURST`); over it, the answer is `429 rate_limited`.
- **The answer** is `{interval, stop}`. `stop` is `{code: "blocked", message}` when the viewer was blocked during playback. The session is then revoked, so manifests and keys stop too.
- **Server events:** a session started or refused, the first manifest and the first key a session gets, and refused key requests.
- **Buffering:** with `ANALYTICS_BUFFER` on (Docker and production), events wait in a Redis list. The `flush_events` task writes them in batches every `ANALYTICS_FLUSH_SECONDS` (5), or at once when `ANALYTICS_FLUSH_SIZE` rows are waiting. With it off (local, tests) they are written straight away.
- **Bandwidth:** each heartbeat estimates bytes as bitrate times seconds watched. Flushing adds them up per organization and UTC day, and `apps.analytics.ingest.bandwidth_bytes(org, day)` reads the total back for plan metering (Phase 9).

**Dashboard API** (`/api/app/analytics/`, needs *View analytics*):
- **Tabs:** `overview/` (KPIs and a 30-day series), `bandwidth/` (with storage), `videos/`, `videos/{id}/` (with a 5-second engagement heatmap), `views/`, `watch-time/` (per userId), `devices/` and `blocked/` (refused playbacks by reason).
- **Filters:** `start`, `end` (UTC days, up to 400), `folder` (subfolders included), `video` and `user_id`.
- **Answer:** `{gated, feature, required_plan, data}`. When the plan lacks the tab's feature, `gated` is true and `sample` holds made-up data of the same shape, for a blurred preview with an upgrade prompt.

**Plan gating** (features in [plans.json](plans.json)):
- **Per-viewer watch time** (`perUser`) and the **piracy tracker** and blocked tab (`piracy`) start at Growth. **Watch-time rules** (`watchRules`) start at Scale.
- **History:** `analyticsRetention` limits how far back a range can start: 30 days on Starter, 90 on the trial. The range answer says when it was `clamped`.
- **Writes** to a gated feature answer `402 plan_feature_unavailable`.
- **Demo:** Demo Academy is on Growth, so its watch-time rules page shows the upgrade prompt.

**Piracy rules.** Each hit is stored as a finding with its evidence, at most once per session, hour or day:

| Rule | Checked | Fires when | Weight |
| --- | --- | --- | --- |
| `concurrent_sessions` | heartbeat | One userId plays on more devices at once than `sharing_sessions` (3) | 30 |
| `many_ips`, `many_countries` | every 5 min | One userId starts sessions from more than `sharing_ips` (5) addresses or `sharing_countries` (2) countries in 24 hours | 25, 30 |
| `bad_origin` | session start | The page is not on the OTP's or the account's whitelist | 20 |
| `otp_reuse` | session start | A second browser or network opens an OTP | 25 |
| `devtools`, `webdriver`, `headless`, `no_eme` | heartbeat | The player reports developer tools, automation, a headless browser or no encrypted-media support | 10, 35, 35, 10 |
| `license_failures` | every 5 min | A session has `license_failures` (5) refused key requests within 30 minutes | 20 |
| `manifest_without_license` | every 5 min | A session fetched a manifest but asked for no key within 5 minutes | 20 |
| `watch_time` | every 5 min | A userId watched a folder's videos for longer than a watch-time rule allows (window 180 days by default) | 40 |
| `concurrent_limit` | session start | The concurrent-session limit refused a session | 15 |
| `blocked_entity` | session start | A blocked userId or IP tried to play | 5 |

**Scoring.** A viewer's score is the sum of their findings' weights over 30 days, with each rule counted at most 3 times. The thresholds turn it into a priority: low from 10, medium from 40, high from 80. Weights, thresholds and the rule limits are per organization (`/api/app/piracy/settings/`).

**Blocking.**
- **By hand:** block a userId or an IP from the tracker, for good or for some hours.
- **Auto-block** is off by default. When it is on, a viewer who reaches medium or high priority (you choose) is blocked for `auto_block_hours`, and optionally their IP too. A watch-time rule can also block on its own.
- **Effect:** a blocked viewer is refused at session start with `blocked`, and a running session stops at its next heartbeat. Every block is audit-logged and emits the `security:blocked` webhook.
- **Concurrent limit (optional):** with `concurrent_limit` set, a new device is refused (`concurrent_limit`) while the userId already plays on that many others. A device counts as playing for 35 seconds after its last heartbeat.

**Tracker API** (`/api/app/piracy/`; reading needs *View analytics*, changes need *Manage security*):
- `summary/`: KPIs (attempts, blocked sessions, confirmed piracy, viewers by priority and rule).
- `viewers/`: viewers with findings, highest score first. Filter with `priority` and `q`, page with `page` and `limit`. `export/` downloads the same table as CSV.
- `timeline/?viewer=`: one viewer's sessions, findings and the team's actions, newest first, with their active blocks.
- `blocks/` (list, `POST` to block, `DELETE blocks/{id}/` to unblock), `warn/` (record a warning), `settings/`, and `watch-rules/` (CRUD).

**Account security** (`/api/app/security/`, needs *Manage security*):
- `settings/`: an account domain whitelist that applies on top of every OTP's whitelist, or replaces them with `override_whitelists`. Country and IP lists in `block` or `allow` mode. Country rules fail closed when the viewer's country is unknown (see `GEOIP_COUNTRY_HEADER`).
- `original-download/`: turns original-file downloads on for 24 hours. Owners and admins get an email, the audit log records it, and an hourly task turns it off again.
- `fairplay/`: FairPlay status (it needs a multi-DRM provider, Phase 11) and the Apple certificate upload, which is validated and stored encrypted.

**Public API:** `GET /v1/analytics/videos/{id}` and `GET /v1/analytics/users/{userId}`, at the viewer level. The second needs a plan with per-viewer analytics.

**Scheduled tasks** (Celery Beat, default queue): `flush_events` every `ANALYTICS_FLUSH_SECONDS`, `run_piracy_rules` every `PIRACY_RULES_MINUTES`, and `expire_original_downloads` every hour.

**Demo data.** `seed_demo` adds 30 days of playback for Demo Academy, refused sessions, findings at every priority, three blocks, a warning and a watch-time rule. Later runs add nothing.

## Marketing site

The site in [frontend/apps/site](frontend/apps/site) is a Next.js static export: `pnpm build` writes plain HTML to `out/`, which any static host or the nginx container can serve. After the build, [scripts/check-links.mjs](frontend/apps/site/scripts/check-links.mjs) fails it if any internal link, sitemap URL or Open Graph image is missing.

**Where to edit what**

| What | Where |
| --- | --- |
| Prices, limits, plan features, trial, Lite pass | [plans.json](plans.json) at the repo root. The backend reads the same file for billing in Phase 9. A schema check in `src/lib/pricing.ts` fails the build if a plan is missing a feature or limit. |
| Features (12), solutions (8), FAQ, glossary, comparisons, testimonials | Typed files in `src/content/`. Each is validated against `src/content/schema.ts` when the site builds, including cross-references (a solution naming a feature that does not exist fails the build). |
| Customer stories, privacy policy, terms | MDX in `src/content/stories/` and `src/content/legal/`. Each file exports a `meta` object. |
| Home, developers, about, affiliate, contact, download challenge copy | `src/content/pages.ts` |
| Header mega-menus and footer columns | `src/content/navigation.ts` (feature and solution links are derived from the content) |
| Contact details, demo calendar, chat launcher, sample-content labels | `src/content/site.ts` and the `NEXT_PUBLIC_*` variables in `.env.example` |
| Page titles, descriptions, sitemap, OG images | `src/lib/routes.ts`: one entry per page drives all three |

Testimonials, customer stories, logos, home metrics and the comparison scores are fictional placeholders. Each shows a small "Sample content" label while `sampleContent` is `true` in `site.ts`. Replace them with real, approved material before launch, then turn the flag off.

**Forms.** The contact and affiliate forms post to `/api/site/contact/` and `/api/site/affiliate/` on the backend (`apps.support`). Each submission is saved (see the Django admin), checked with Cloudflare Turnstile, which is free, limited per IP (`SITE_FORM_THROTTLE`, default 5 an hour), and emailed to `SITE_FORM_NOTIFY_EMAILS`. With `TURNSTILE_SECRET_KEY` empty, the check is skipped when `DEBUG` is on and every submission is refused otherwise. `check --deploy` warns about it (`support.W001`). For local testing, use Cloudflare's always-pass keys: site key `1x00000000000000000000AA` (already the default in `.env.example`) and secret `1x0000000000000000000000000000000AA`. The site needs `CORS_ALLOWED_ORIGINS` to include its origin.

**Free tools.** Six tools under `/tools/` run entirely in the visitor's browser: VOD and live bandwidth calculators, a video compressor, an AI caption generator, and HLS and DASH stream testers.
- **Where things live:** tool copy and the sample streams are in `src/content/tools.ts`. The formulas and other pure logic are in `src/lib/tools/`.
- **Compressor and burn-in:** both use [Mediabunny](https://mediabunny.dev) on the browser's WebCodecs encoders. If a browser lacks WebCodecs, the page says so.
- **Caption generator:** runs Whisper through transformers.js in a Web Worker, using WebGPU when available and WebAssembly otherwise. Model weights download once from the public Hugging Face hub and the ONNX runtime from jsDelivr; the audio never leaves the device. Captions export as SRT or WebVTT.
- **Stream testers:** use hls.js and dash.js. Share links look like `/tools/hls-player-test/?src=<stream URL>`; opening one loads the stream but never starts playback.
- **Bundle size:** each heavy library is loaded by dynamic import on its own page only, so the rest of the site's bundles are unchanged.

**Docs site** ([frontend/apps/docs](frontend/apps/docs)) is Docusaurus.
- **Build:** `pnpm build` first runs `scripts/copy-openapi.mjs`, which copies `backend/openapi-public.yml` to `static/`. The copy is checked in, and the build fails if neither file exists. It then generates the API reference under `/api` with docusaurus-plugin-openapi-docs.
- **Guides:** Quickstart, Authentication, Playback flow, Uploading, OTPs and policies, Webhooks, Rate limits and idempotency, Errors, Player URL parameters, `player.js`, and Captions and chapters.
- **Hosts:** the brand name and example hosts come from `brand.json`. Set `DOCS_API_URL` and `DOCS_PLAYER_URL` to change the hosts. Dashboard docs links use `VITE_DOCS_URL`.

**Book a demo and chat.** The floating "Book a demo" button opens `NEXT_PUBLIC_DEMO_CALENDAR_URL` in a modal. With no calendar set, it links to the contact form. The chat launcher supports `none` and `link` (any support URL). An embedded chat widget needs a vendor, which has not been chosen yet.

## Build phases

| Phase | Scope | Status |
| --- | --- | --- |
| 1 | Repo scaffold: apps, settings, tenancy, Celery, Channels, Docker, design system, Storybook, CI | Done |
| 2 | Marketing site: header, footer, home, features, pricing, solutions, contact, FAQ, glossary | Done |
| 3 | Auth, organizations, roles, trial provisioning | Done |
| 4 | Upload pipeline, transcode and packaging, video library, video drawer | Done |
| 5 | OTP API, playback session, player, watermark, captions, embed, `player.js` SDK | Done |
| 6 | API keys, full REST API, webhooks, policies, docs site | Done |
| 7 | Analytics ingest (ClickHouse), dashboards, piracy tracker | In progress (backend done) |
| 8 | Live streaming, chat, polls, recording to VOD | Planned |
| 9 | Billing, usage metering, top-ups, invoices, team seats | Planned |
| 10 | Free tools | Done |
| 11 | Multi-DRM adapter, mobile SDK stubs, WordPress plugin | Planned |
| 12 | Hardening: e2e, load test, accessibility audit, performance budget | Planned |

## Version pins

The frontend pins the majors named in the build spec: React 19, MUI 7 / MUI X 8, Tailwind 4, Vite 6, Storybook 8.6, Next.js 15 and TypeScript 5.9. Newer majors exist. Upgrade them deliberately, one at a time.
