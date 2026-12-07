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
  packages/mobile-sdk-react-native   React Native SDK (preview): WebView player, typed stubs
sdks/flutter/       Flutter SDK (preview), outside the pnpm workspace
integrations/       WordPress plugin (integrations/wordpress/vaultstream)
frontend/e2e        Playwright end-to-end and axe tests (@vaultstream/e2e)
loadtest/           Locust load test for the OTP and playback session endpoints
docs/               Accessibility report and other project notes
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
DRM vendor settings are commented out: no paid vendor has been chosen, and the vendor adapters are documented stubs (see [DRM and integrations](#drm-and-integrations)). Payments use the manual provider (bank transfer, marked paid by staff); see [Billing](#billing).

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

## Run the full stack natively on Windows (no Docker)

Real uploads (transcode, packaging, encrypted HLS and DASH playback) and real live streams (OBS → MediaMTX → transcoder → player, chat, recording to VOD) on one Windows machine, without Docker or admin rights. Every tool is free, open source and downloaded into `.tools/` (gitignored). Nothing is installed system-wide, no PATH edits, no services.

You need the backend venv from [Backend](#3-backend) (`backend\.venv`) and, for the UI, `pnpm dev` in `frontend\`.

```powershell
powershell -ExecutionPolicy Bypass -File scripts\native\setup.ps1    # download and verify the tools (once; idempotent)
powershell -ExecutionPolicy Bypass -File scripts\native\start.ps1    # start everything in the background
powershell -ExecutionPolicy Bypass -File scripts\native\status.ps1   # what is running, ports, /readyz
powershell -ExecutionPolicy Bypass -File scripts\native\stop.ps1     # stop everything start.ps1 started
```

`setup.ps1` pins exact releases and checks each download's SHA-256 against the hash in the script and, where the project publishes one, against its checksum file:

| Tool | Version | Replaces (Docker) |
| --- | --- | --- |
| FFmpeg + ffprobe (gyan.dev essentials build) | 9.1 | `mwader/static-ffmpeg` |
| Shaka Packager | v3.9.3 | same |
| MediaMTX | v1.22.1 | same |
| Redis for Windows (redis-windows/redis-windows: the official source, built for Windows) | 8.12.0 | Redis |
| Versity S3 Gateway (Apache 2.0) | v1.11.0 | MinIO (its open-source binaries are no longer distributed) |

`start.ps1` uses `config.settings.native`: like `config.settings.local` (the same `backend\db.sqlite3`, so the same demo logins), plus Redis for the cache, websockets and Celery, the S3 gateway, the tools in `.tools`, and MediaMTX. Every setting can be overridden from the environment or `.env` (see the native block in [.env.example](.env.example)). It starts, in order, with logs in `.tools\logs\<name>.log` and PIDs in `.tools\run\`:

| Process | Address | What it does |
| --- | --- | --- |
| `redis` | `127.0.0.1:6379` | Redis: cache, sessions, channel layer (dashboard and chat sockets), Celery broker and results |
| `s3` | http://localhost:9000 | Buckets `vs-source` and `vs-media` (data in `.tools\data\s3`), CORS for the dashboard and player, access key `minioadmin` |
| `api` | http://localhost:8000 | `migrate`, then uvicorn: dashboard API, public API, websockets, license endpoints (`/license/`), live hooks |
| `runner` | `127.0.0.1:8095` | Runs the live transcoders (see below) |
| `mediamtx` | `rtmp://localhost:1935/live`, `srt://localhost:8890` | Live ingest; API on `127.0.0.1:9997`; config generated into `.tools\mediamtx\vaultstream.yml` from `infra\mediamtx\mediamtx.yml` |
| `worker` | | Celery worker for `default,media,packaging,captions` (thread pool; `WORKER_CONCURRENCY`, default 4) |
| `beat` | | Celery beat: live health samples, analytics flushes, cleanup |

Then run `python manage.py seed_demo` once (with `DJANGO_SETTINGS_MODULE=config.settings.native`, or reuse a database seeded under `local`), open http://localhost:5173/app/ and sign in as `demo@vaultstream.dev`. Uploads go straight to the S3 gateway and are processed by the worker, and the dashboard shows progress live.

**OBS.** Create a stream in **Live**, then in OBS set **Settings, Stream, Service: Custom**, **Server** `rtmp://localhost:1935/live` and the stream key from the dashboard. Any RTMP encoder works, for example `ffmpeg -re -f lavfi -i testsrc2=size=1280x720:rate=30 -f lavfi -i sine -c:v libx264 -g 60 -c:a aac -f flv "rtmp://localhost:1935/live/<stream id>?key=<key>"`. To accept encoders from other machines, start with `$env:NATIVE_BIND = '0.0.0.0'` (Windows asks to allow MediaMTX through the firewall).

**How live works on Windows.** MediaMTX runs `runOnReady` commands inside a Windows job object and kills them outright when the encoder stops, which would lose the last segments and the recording's done marker. So the `runOnReady` command (`python -m workers.live run`) hands the broadcast to the `runner` process (`LIVE_RUNNER_ADDRESS`), which runs the transcoder outside the job. When MediaMTX kills the command, the runner tells the transcoder to finish cleanly. `runOnNotReady` is `python -m workers.live not-ready`. On Linux and in Docker, `LIVE_RUNNER_ADDRESS` is empty and nothing changes.

**Limits compared with Docker.**

- Analytics are stored in SQL (`ANALYTICS_STORE=sql`), not ClickHouse. Email goes to the API's console log (`.tools\logs\api.log`, for verification codes), not Mailpit. There is no Flower, nginx or Storybook process.
- Redis is the Windows build from redis-windows/redis-windows, because Redis has no official Windows build. Microsoft's Garnet was tried first and dropped: its blocking list pops (`BRPOP`) sometimes never return, which left uploads stuck at *queued*. `backend\.venv\Scripts\python.exe scripts\native\redis_check.py` checks everything the stack needs against the running server, including that case.
- Redis keeps an append-only file in `.tools\data\redis`, so queued tasks and sessions survive a restart. The database (SQLite) and the S3 data (`.tools\data`) survive too.
- The worker uses threads (prefork does not work on Windows). Transcodes run in FFmpeg processes, so this is not a bottleneck on one machine.
- MinIO's console (:9001) has no equivalent here. Use the dashboard, or any S3 client pointed at http://localhost:9000.

## Demo accounts

`seed_demo` creates the organization **Demo Academy** with:

| Email | Role | Password |
| --- | --- | --- |
| demo@vaultstream.dev | Owner | `vaultstream-demo-2026` |
| uploader@vaultstream.dev | Uploader | `vaultstream-demo-2026` |
| analyst@vaultstream.dev | Analyst | `vaultstream-demo-2026` |

Demo Academy is on the Growth plan (started 25 days ago, for a year) and has one pending invitation (`new.editor@vaultstream.dev`, Admin). A second user, `trial@vaultstream.dev` (same password), owns **Tara's account**, which is on the free trial, so you can see the trial banner and limits. All demo addresses are already verified. Demo Academy also has a small library: nested folders, tags and 12 videos covering every status (ready, processing, queued, uploading, failed, and one in trash), plus the recording of a past live webinar. These are records only, with no media files, so they have no posters and cannot be played. Upload a real file to see the pipeline. For playback, seeding also adds two player profiles, a watermark template, chapters and English captions on *Welcome to Demo Academy*, and an API key named **Demo server** (OTP creator level). The key's secret is printed once, the first time you run `seed_demo`; revoke it and make a new one in **Developers** if you lose it. Demo Academy also gets a Live Growth plan and four sample live streams (see [Live streaming](#live-streaming)); the key of *Studio test stream* is printed once too. For billing, Demo Academy has paid invoices (Starter, the upgrade to Growth with a credit, Live Growth and a 100 GB bandwidth top-up), one open storage top-up invoice awaiting payment, and 60 days of metered usage with this month at about 82 % of its bandwidth, so the 80 % warning shows. It also has two support tickets, one answered and one resolved.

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
| S3 API | http://localhost:9000 (MinIO in Docker; Versity S3 Gateway in the [native stack](#run-the-full-stack-natively-on-windows-no-docker)) |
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
| End-to-end tests | `cd frontend && pnpm --filter @vaultstream/e2e e2e` (see [Testing](#testing)) |
| Lighthouse budget for the site | `cd frontend/apps/site && pnpm build && npx -y @lhci/cli@0.15.1 autorun --config=lighthouserc.json` |
| Load test (smoke) | see [loadtest/README.md](loadtest/README.md) |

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

`make check` runs both. The dashboard build fails if it goes over its bundle budget (see [Performance budget](#performance-budget)). CI also migrates and seeds a real Postgres, runs `check --deploy` against the production settings, verifies that `schema.yml` and `openapi-public.yml` are current (a unit test checks this too), and builds the Docker images.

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
- **Organizations and the trial.** Each new signup gets an organization named after them ("Ada's account") and a free trial whose terms come from the `trial` block of [plans.json](plans.json): 30 days, 5 GB of bandwidth, 10 GB of storage, up to 4 videos, 3 team seats, and every feature except FairPlay. A person gets one trial: organizations they create later start without a plan. Lapsed trials are marked expired by the `expire_plans` Celery beat task. The sidebar meters show storage, video counts and this month's bandwidth (see [Billing](#billing)). Sizes everywhere are decimal: 1 GB is 1,000,000,000 bytes, in the dashboard, the meters and billing.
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

Segments are 4 seconds. Content keys exist only in Postgres (`license.ContentKey`), wrapped with `FIELD_ENCRYPTION_KEY` (Fernet) or AWS KMS (`KMS_KEY_ID`). They are never written to a bucket. The HLS key URI points at `{LICENSE_URL}/v1/keys/{kid}`, which the license service serves only to a live playback session (see [Secure playback](#secure-playback)). `check --deploy` fails if neither key setting is configured (`license.E001`) or if the Fernet key is invalid (`license.E002`). Storage counts the source and both packages. With a DRM provider configured, new videos are packaged with CENC (DASH) and CBCS (HLS) instead; see [DRM and integrations](#drm-and-integrations).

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

   `offline: {"allowed": true, "rentalSeconds": 86400}` allows offline downloads only with a DRM provider that issues persistent licenses (see [Offline](#drm-and-integrations)); otherwise it is refused with `offline_unavailable`.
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
- **Heartbeats:** the player sends `start`, `heartbeat`, `pause`, `seek`, `ended` and `error` events, timed by the interval the server returns.
  - Each carries the time actually played (`watchedSeconds`), the current rendition, buffer, dropped frames and client signals.
  - When the page is hidden or closed, the last event goes out with `sendBeacon` (text/plain).
  - A `stop` reply pauses playback, tears down the engine and shows the server's message.
  - A 401 stops heartbeats, a 429 waits for `Retry-After`, and demo mode sends none.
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

**DRM.** Widevine, FairPlay and PlayReady go through the multi-DRM adapter described in [DRM and integrations](#drm-and-integrations). No paid vendor is chosen, so the vendor adapters are stubs and playback uses the Encrypted tier unless `DRM_PROVIDER=mock` is set for testing.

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

**Usage.** Requests, errors (4xx and 5xx, 429s included) and 429s are counted per key per day. **Developers** charts the last 30 days from `GET /api/app/developers/usage/`. With `API_USAGE_BUFFER=true` (the default outside local and test settings; needs Redis) the counters go to a Redis hash instead of the database, and the `flush_api_usage` Beat task writes them every `API_USAGE_FLUSH_SECONDS` (30). The usage report adds counts that are not yet flushed, so the chart is never behind. Without Redis the buffer falls back to process memory.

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

A policy is a named, reusable set of OTP rules: `ttl`, `whitelisthref` (domains), `ipGeo`, a watermark (`annotate` layers or `watermarkTemplateId`, not both), `player`, and `offline` (needs a DRM provider with persistent licenses). Manage policies with `/v1/policy`, or in the dashboard at `/api/app/policies/` (reading needs view rights, changes need *Manage security*). Pass `policyId` in an OTP request to apply one.

**How a policy merges into an OTP request.** The policy fills in what the request leaves out. Any field the request sends wins, whole, over the policy's value:

| OTP request field | Policy field | Rule |
| --- | --- | --- |
| `ttl` | `ttl` | Request, else policy, else `OTP_DEFAULT_TTL` |
| `whitelisthref` | domains | The request's list replaces the policy's |
| `ipGeo` | IP and country rules | The request's object replaces the policy's (not merged key by key) |
| `annotate` or `watermarkTemplateId` | watermark layers or template | Either request field replaces the policy's watermark |
| `player` | player profile | Request, else policy |
| `offline` | `offline` | Request, else policy. A policy's offline is dropped for a video that can't be downloaded; a request's is refused |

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
| `live:started`, `live:ended`, `live:recording_ready` | Live streams (see [Live streaming](#live-streaming)) |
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

**In the dashboard.**
- **Overview:** views, watch hours, bandwidth, storage and blocked playbacks, with 30-day charts. A new account sees clearly labelled sample data, and a "Get started" checklist tracks real progress.
- **Analytics** (`/analytics`): seven tabs.
  - Tabs: bandwidth and storage, video usage, views, per-video views with a watch heatmap, watch time, devices and browsers, and blocked playback.
  - Period, folder, video and user filters stay in the URL, and tables are sortable.
  - Plan-gated features show a blurred sample that links to Billing.
- **Piracy tracker** (`/piracy`):
  - Ranks viewers by risk, with a priority filter, search, pagination and CSV export. Each viewer opens a timeline.
  - Warn, block (by IP or user ID) and unblock need the *Manage security* permission and a confirmation.
  - Blocks, scoring rules and watch-time rules have their own tabs.
- **Security** (`/security`): the domain whitelist and its override, country and IP rules, FairPlay certificate upload for iOS and Safari, and the time-limited original-download switch.
- **Docs guides:** `/analytics`, `/piracy-protection` and `/account-security`.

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
- `original-download/`: turns original-file downloads on for 24 hours. Owners and admins get an email, the audit log records it, and an hourly task turns it off again. While it is on, the video drawer shows **Download original**, which calls `POST /api/app/videos/{id}/original/` (needs *Edit content*) for a 5-minute signed link to the uploaded file. Each link is audit-logged (`video.original_downloaded`); with the switch off the answer is `403 original_download_disabled`.
- `fairplay/`: FairPlay status (`provider_required`, `plan_excluded`, `certificate_required` or `ready`) with the DRM provider's status, and the Apple certificate upload, which is validated and stored encrypted.

**Public API:** `GET /v1/analytics/videos/{id}` and `GET /v1/analytics/users/{userId}`, at the viewer level. The second needs a plan with per-viewer analytics.

**Scheduled tasks** (Celery Beat, default queue): `flush_events` every `ANALYTICS_FLUSH_SECONDS`, `run_piracy_rules` every `PIRACY_RULES_MINUTES`, and `expire_original_downloads` every hour.

**Demo data.** `seed_demo` adds 30 days of playback for Demo Academy, refused sessions, findings at every priority, three blocks, a warning and a watch-time rule. Later runs add nothing.

## Live streaming

Encoders publish RTMP or SRT to MediaMTX. Viewers watch encrypted HLS from the media bucket, through the same OTP, playback session and license flow as videos, and they can chat and answer polls. Each broadcast can be recorded into the video library. Everything here is open source and runs on your own servers.

**Plans.** Live needs a current live subscription (`kind: "live"` in [plans.json](plans.json), catalog `live`) or the free trial, which includes every live feature. Without either, the API answers `402 live_unavailable`, and the ingest hook refuses encoders. Each plan feature gates one setting, and a gated setting answers `402 plan_feature_unavailable`:

| Feature | Gates | Lowest plan with it |
| --- | --- | --- |
| `latency` | `latency_mode: low` | Live Growth |
| `dvr` | DVR | Live Starter |
| `recording` | Recording to VOD | Live Starter |
| `chat` | Any chat mode other than `off` | Live Starter |
| `polls` | Polls and quizzes | Live Growth |

The plan's `concurrentViewers` limit refuses new viewers with `403 viewer_limit`.

**Going live with OBS.**
1. Create a stream in the dashboard, or with `POST /v1/live`. The stream key is shown only once; rotate it if you lose it.
2. In OBS, open **Settings, Stream**. Choose **Custom**, set **Server** to the RTMP server (`rtmp://localhost:1935/live` locally, from `LIVE_RTMP_INGEST_URL`), and paste the stream key, which looks like `{stream id}?key=lsk_…`.
3. In **Output**, set the keyframe interval to 2 s, with x264 or a hardware encoder and AAC audio at 48 kHz. Up to 1080p30 at 4 to 6 Mbps works well.
4. For SRT, use the SRT URL instead: `srt://host:8890?streamid=publish:live/{id}:{id}:{key}&pkt_size=1316&latency=2000000`.
5. Click **Start Streaming**. The stream turns `live` within a few seconds. Dashboards see `live.status` and `live.health` events on the notifications socket.

**How it works.**

```
OBS ──RTMP/SRT──► MediaMTX ──auth hook──► Django /internal/live/auth (stream key, plan)
                     │ runOnReady
                     ▼
     python -m workers.live run (same container)
       ├─ ffprobe the stream (local RTSP)
       ├─ POST /internal/live/ready  ─► LiveSession + per-session ContentKey + the job
       ├─ ffmpeg: 1080/720/480/360 H.264+AAC, fMP4 HLS, keyframes every segment
       ├─ upload loop ─► s3://media/live/{stream}/{session}/hls/…  (segments AES-128 encrypted on the
       │                 way, then playlists with the key tag, then master)
       ├─ POST /internal/live/stats every 5 s (fps, speed)
       └─ on exit: last upload, then hls/_done_{run}
                     │ runOnNotReady
                     ▼
     POST /internal/live/not-ready ─► session ended ─► record_session (media queue)
```

- **Where the transcoder runs.** It runs inside the MediaMTX container. That is the `live` target of [backend/Dockerfile](backend/Dockerfile): the media worker image with FFmpeg plus the MediaMTX binary. The config is [infra/mediamtx/mediamtx.yml](infra/mediamtx/mediamtx.yml).
  - **One process per broadcast.** MediaMTX starts one process for each broadcast (`runOnReady`) and restarts it if it crashes (`runOnReadyRestart`).
  - **Restarts resume the broadcast.** A restarted process resumes the same session and key with a new `run`. Its segment numbers start at `(run - 1) × 1,000,000`, so they never collide with earlier runs.
  - **Scaling.** Scale ingest by running more of these containers behind a TCP/UDP load balancer.
- **Hooks.** `/internal/live/{auth,ready,not-ready,stats}` need `LIVE_HOOK_SECRET`, sent as the `X-Live-Hook-Secret` header or the `secret` query parameter. With the secret empty, every call is refused.
  - **Keep them private.** nginx answers 404 for `/internal/`, and production must not route it either. Production settings exempt the hooks from the HTTPS redirect, so MediaMTX can call them over the private network. Add the hook host (for example `web`) to `DJANGO_ALLOWED_HOSTS`.
  - **Reconnects.** An encoder that drops can reconnect to its ended stream within `LIVE_RECONNECT_GRACE` (120 s).
  - **Who can read from MediaMTX.** Reads are allowed only from `LIVE_READ_NETWORKS`. In practice that is the transcoder over local RTSP. MediaMTX's own HLS and WebRTC servers are off.
- **Latency.** FFmpeg writes whole segments, not LL-HLS partial segments.
  - **`low`:** 1-second segments with `-tune zerolatency`, about 3 to 6 s behind the encoder.
  - **`normal`:** 4-second segments, about 12 to 20 s behind.
- **DVR.** With DVR on, the playlist keeps `dvr_window` seconds (60 s to 4 h; 30 min by default) and the session's `dvrWindow` tells the player how far back to allow. With DVR off, the playlist keeps about 30 s.
- **Health.** Celery Beat runs `workers.live.poll_health` every `LIVE_HEALTH_SECONDS` (10). It reads MediaMTX `/v3/paths/list` and stores a sample per broadcast, keeping the last 90. It pushes `{"type": "live.health", streamId, sessionId, sample, viewers, peakViewers}` to the org group.
  - **Sample fields:** bitrate, fps, keyframe interval, readers, viewers, transcoder speed, and `issues`. The issues are `no_data`, `keyframe_interval` (over 4 s), `low_fps` (under 20) and `transcoder_slow` (under 0.9×).
  - **Lost broadcasts.** A broadcast whose path has vanished 3 polls in a row ends as `lost`.
- **Viewers.** Heartbeats from live sessions count viewers in 15-second buckets (`apps.analytics.liveness.stream_seen`). The count is in the API, the health samples and `peak_viewers`.

**Playback.**
- **Getting a session.** `POST /v1/live/{id}/otp` takes the same body as a video OTP, including `policyId`. The stream's own domains, IP/country rules, watermark and player fill in whatever the request leaves out.
- **Starting it.** The player starts the session with the usual `POST /v1/playback/session`. A session can start only while the stream is `live`. Otherwise the answer is `409 stream_not_live`, `stream_scheduled` or `stream_ended`.
- **Keys.** A live session's `kids` holds only its own broadcast's key. The license service refuses any other kid with `key_not_allowed`. It also refuses once the broadcast's segments are deleted (`404 stream_unavailable`) or the live plan ends (`403 plan_inactive`).
- **Caching.** Live manifests are proxied with `Cache-Control: no-cache` and cached for 1 s.
- **What the session response adds:**

```json
{
  "isLive": true,
  "dvrWindow": 1800,
  "live": {"streamId": "…", "status": "live", "startedAt": "…", "latencyMode": "normal",
           "segmentSeconds": 4, "dvr": {"enabled": true, "window": 1800}},
  "chat": {"mode": "anonymous", "url": "wss://api…/ws/live/{id}/chat?token=…", "token": "…",
           "canSend": true, "needsName": true, "name": null, "slowMode": 0, "maxLength": 300}
}
```

For videos, these keys are `"isLive": false` and `null`. `sources.dash` and `thumbnails` are `null` for live. Player heartbeats may send `isLive: true`; the field is informational, because the session already knows.

**Chat.** There are three modes:
- **`anonymous`:** viewers pick a display name first.
- **`authenticated`:** only viewers whose OTP has a `userId` can send, under the OTP's `name` (or the userId). Everyone else can read.
- **`off`:** the socket is closed with code 4403.

The chat token in the session is signed and lasts as long as the session. It names the stream and an opaque author id. The author id comes from the userId, or else from the device, so reloading the page doesn't escape a mute.

How messages are handled:
- **Text:** plain text, at most 300 characters, with control characters removed. Clients must escape it when they render it.
- **History:** new connections get the last 50 messages.
- **Rate limits:** sends and votes are limited per connection by a token bucket (`CHAT_RATE_PER_MINUTE` 20, burst `CHAT_RATE_BURST` 5). Slow mode adds a per-viewer delay of 0 to 300 s.

**Polls and quizzes.**
- **Lifecycle:** `draft → open → closed`. Only drafts can be edited.
- **Votes:** each viewer gets one vote per poll; a second vote answers `already_voted`.
- **Results:** they go out live, at most once a second per poll, and a trailing update always sends the final count.
- **Quizzes:** viewers don't see a quiz's results or right answer until a moderator closes it and then reveals it.

**Chat protocol.** Every frame is JSON with a `type`. The close codes are 4401 (bad or missing token or login), 4403 (chat off, or no *Manage live* permission) and 4404 (unknown stream).

Viewer socket: `ws(s)://{api}/ws/live/{streamId}/chat?token={chat.token}`. It accepts the player's origin and `LIVE_CHAT_ALLOWED_ORIGINS`.

| Direction | Message |
| --- | --- |
| server → | `{"type":"hello","role":"viewer","stream":{id,title,status},"chat":{mode,slowMode,maxLength},"me":{id,name,canSend,reason,needsName,muted,mutedUntil},"history":[message…],"polls":[poll…]}` |
| → server | `{"type":"set_name","name":"Ada"}` (anonymous mode) → `{"type":"me","name":"Ada"}` |
| → server | `{"type":"send","text":"Hello"}` → everyone gets `{"type":"message","message":{id,author:{id,name,role},text,createdAt}}` |
| → server | `{"type":"vote","pollId":3,"option":1}` → `{"type":"vote_ok","pollId":3,"option":1}` |
| → server | `{"type":"ping"}` → `{"type":"pong"}` |
| server → | `{"type":"poll","poll":{id,kind,question,options,status,revealed,results:{counts,total}\|null,totalVotes,correctOption,openedAt,closedAt,myVote}}`, `{"type":"poll_removed","id"}` |
| server → | `{"type":"message_deleted","id"}`, `{"type":"chat_cleared"}`, `{"type":"chat_settings","mode","slowMode"}`, `{"type":"stream_status","status"}` |
| server → | `{"type":"muted","until"}` and `{"type":"unmuted"}` (to the muted viewer only) |
| server → | `{"type":"error","code","message","retryAfter"?}`. The codes are `name_required`, `invalid_name`, `name_fixed`, `read_only`, `chat_off`, `muted`, `slow_mode`, `rate_limited`, `empty`, `too_long`, `poll_not_found`, `poll_closed`, `invalid_option`, `already_voted`, `invalid_vote`, `stream_unavailable` and `unknown_type`. |

Moderator socket: `ws(s)://{api}/ws/live/{streamId}/moderate/`. It uses the dashboard session cookie, needs *Manage live* in the stream's organization, and accepts the app's own hosts only.

| Direction | Message |
| --- | --- |
| server → | `{"type":"hello","role":"moderator","stream","chat","me":{id,name},"history":[message with author.userId…],"polls":[poll with results and correctOption…],"mutes":[{authorId,name,until,createdAt}],"viewers"}` |
| → server | `{"type":"send","text"}`, `{"type":"delete","messageId"}`, `{"type":"mute","authorId","minutes"?}` (empty means until unmuted), `{"type":"unmute","authorId"}`, `{"type":"slow_mode","seconds"}`, `{"type":"clear"}`, `{"type":"ping"}` |
| server → | Every viewer event, in the moderator view: author `userId`, and quiz results and `correctOption` before the reveal. Also `{"type":"muted","mute":{…}}` and `{"type":"unmuted","authorId"}`. Errors use the same shape, plus `message_not_found`, `invalid_author`, `invalid_minutes`, `invalid_slow_mode` and `live_unavailable`. |

**Recording to VOD.**
- **When it runs.** When a recorded broadcast ends, `workers.live.record_session` runs on the media queue. It waits for the transcoder's `_done` marker, or for `LIVE_RECORDING_WAIT` (300 s).
- **What it builds.** It decrypts the top rendition's segments with the broadcast's key, joins each run's init and segments, and remuxes them with `ffmpeg -c copy` into one MP4. No clear copy is ever stored in the media bucket.
- **Where it goes.** The MP4 becomes a video in the root folder **Live recordings**, with params `liveStreamId` and `liveSessionId`, and goes through the normal pipeline.
- **When it's ready.** The broadcast's recording status moves `pending → processing → ready` (or `failed`), and `live:recording_ready` fires. Its payload is the stream object plus `sessionId` and `video`.
- **Plan limits.** Video plan limits apply. An account with a live plan but no video plan still keeps its recordings. Note that a video plan is what lets recordings play as videos.
- **Cleanup.** Live segments are deleted `LIVE_SEGMENT_RETENTION_HOURS` (24) after a broadcast ends (`cleanup_sessions`, hourly). A recording still waiting holds them for one more period. Deleting a stream deletes its segments; its recordings stay.

**Public API** (tag *Live*):
- `POST /v1/live` (editor): create a stream. The answer includes `streamKey`, shown once. Idempotent with `Idempotency-Key`.
- `GET /v1/live/{id}` (viewer): status, settings, ingest with the key masked, the current or latest broadcast, and the last 10 recordings.
- `POST /v1/live/{id}/start` (editor): makes a scheduled or ended stream `idle`, so encoders can connect.
- `POST /v1/live/{id}/stop` (editor): kicks the publisher through the MediaMTX API and ends the stream.
- `DELETE /v1/live/{id}` (editor): `409 stream_live` while live.
- `POST /v1/live/{id}/otp` (otpCreator): a viewer OTP.

**Webhooks:** `live:started` and `live:ended` (the stream object plus `sessionId`), and `live:recording_ready`.

**Dashboard API** (`/api/app/live/`; reading needs *View content*, changes need *Manage live*):
- **Access:** `access/` returns the plan, its features, `concurrent_viewers` and the plan to upgrade to.
- **Streams:** `streams/?tab=active|scheduled|past` (GET, POST), and `streams/{id}/` (GET, PATCH, DELETE).
  - **Fields:** title, description, `scheduled_at` (a future time makes the stream `scheduled`), `chat_mode`, `slow_mode_seconds`, `dvr_enabled`, `dvr_window`, `record`, `latency_mode`, `player`, `domains`, `ip_geo`, `watermark` and `watermark_template_id`.
  - **Locked while live:** latency, DVR and recording can't change while the stream is live (`409 stream_live`).
- **Per stream:** `rotate-key/`, `start/`, `stop/`, `preview-otp/`, `health/` (status, viewers, peak and samples) and `sessions/`.
- **Moderation:**
  - `chat/` (GET history with `before` and `include_deleted`; POST sends as moderator), `chat/{messageId}/` (DELETE) and `chat/clear/`.
  - `mutes/` (GET, and POST `{author_id, minutes}`), `mutes/{authorId}/` (DELETE) and `slow-mode/` (PUT `{seconds}`).
- **Polls:** `polls/` (CRUD), plus `polls/{id}/open/`, `close/` and `reveal/`.

**Local setup.**
- **Start it.** `docker compose -f infra/docker-compose.yml up -d` builds the `mediamtx` service from the `live` target and sets `LIVE_HOOK_URL=http://web:8000/internal/live`. Both containers share `LIVE_HOOK_SECRET`.
- **Publish.** Point OBS at `rtmp://localhost:1935/live`.
- **Demo data.** `seed_demo` adds a Live Growth plan to Demo Academy and four streams:
  - **Office hours (sample):** looks live, with health history, chat, an open poll and a draft quiz. It refuses real encoders. It has no video segments, so playback sessions for it answer `409 sample_stream`, and the dashboard's preview shows the player in demo mode, with the watermark, and a note explaining why.
  - **Studio test stream:** for OBS. Its key is printed once.
  - **Spring launch Q&A:** scheduled.
  - **A past webinar:** its recording is in **Live recordings**.

**Settings:** `MEDIAMTX_API_URL`, `LIVE_RTMP_INGEST_URL`, `LIVE_SRT_INGEST_URL`, `LIVE_HOOK_SECRET`, `LIVE_HOOK_URL`, `LIVE_TRANSCODER_INPUT`, `LIVE_CHAT_WS_URL`, `LIVE_CHAT_ALLOWED_ORIGINS`, `LIVE_INTERNAL_READS`, `LIVE_READ_NETWORKS`, `LIVE_RECONNECT_GRACE`, `LIVE_RECORDING_WAIT`, `LIVE_SEGMENT_RETENTION_HOURS`, `LIVE_HEALTH_SECONDS`, `CHAT_RATE_PER_MINUTE` and `CHAT_RATE_BURST` (see [.env.example](.env.example)). `check --deploy` notes when `LIVE_HOOK_SECRET` is empty (live ingest off, `live.I001`) and warns when it is short or the development value (`live.W001`).

**Not yet.**
- **No LL-HLS parts.** There are no `EXT-X-PART` partial segments (see Latency).
- **AES-128 only.** Live is AES-128 HLS only; DRM for live streams is future work (sessions return an empty `drm` block).
- **Dashboard and player.** The dashboard pages and the player's live UI are built in the Phase 8 frontend.

**Dashboard.** The Live page (`/app/live`) lists streams under three tabs:
- **Active:** streams that are live or waiting for the encoder.
- **Scheduled.**
- **Past.**

Without a live plan, the page shows an upgrade card instead, and settings the plan doesn't include are disabled with an upgrade hint.

**Create stream** takes the title, chat mode, DVR and its window, recording, latency and an optional start time. It then shows the stream key and ingest URLs, once only.

A stream's page has these tabs:
- **Overview:**
  - A preview in the real player (`preview-otp`).
  - Health: bitrate, fps, keyframe interval, viewers and peak, issues, and a chart. It updates from `live.health` events, with polling as a fallback.
  - Ingest settings with **Rotate key**. The new key is shown once.
  - OBS and vMix steps, and how the stream and its recordings are protected.
- **Chat:** moderation over the moderator socket. Send as moderator, delete, mute for a while or until lifted, slow mode, clear, and the muted list. The socket reconnects with backoff.
- **Polls and quizzes:** drafts, open, close, reveal and delete, with live result bars.
- **Embed:** the server-side `POST /v1/live/{id}/otp` request in six languages, and the iframe.
- **Settings:** saved with an explicit Save button. Latency, DVR and recording are locked while the stream is live.
- **Broadcasts:** each broadcast with its recording status and a link to the recorded video.

**Player.** Live sessions load HLS only, with a Shaka live-sync config that depends on `latencyMode`.
- **Live controls:** a LIVE badge, red at the live edge and grey with **Go to live** when behind. A DVR scrubber appears when `dvrWindow > 0`. There is no duration or end screen.
- **Chat and polls:** loaded lazily, only for live sessions with chat, so videos don't pay for them.
- **Heartbeats:** live sessions send `isLive: true`.

The customer guide is in the docs at `/live-streaming`.

## Billing

Billing sells the plans in [plans.json](plans.json) (VOD and live, quarterly or yearly, plus the Lite pass and top-up packs), raises an invoice for every order, meters usage and warns before limits. It never talks to a payment processor directly and never charges anything automatically.

**Payment providers.** `PAYMENT_PROVIDER` picks the implementation of the `PaymentProvider` interface in [backend/apps/billing/providers/](backend/apps/billing/providers/base.py): `create_checkout`, `parse_webhook`, `confirm`, `refund` and `payment_methods`. Two ship, neither a paid vendor:
- **`manual` (default).** The invoice is issued *awaiting payment* with bank-transfer instructions from `BILLING_BANK_DETAILS`. The owners and billing members get it by email, and staff (`BILLING_NOTIFY_EMAILS`) are told. When the money arrives, staff mark the invoice paid: in the Django admin (Billing → Invoices → action *Mark selected invoices paid*) or with `POST /api/app/billing/staff/invoices/{id}/mark-paid/` (Django staff only, body `{reference, note}`). Payment activates the order and emails a receipt. Customers can cancel an open invoice.
- **`fake`.** Completes every checkout at once with a test card. For tests and local demos; `check --deploy` refuses it (`billing.E002`), and an unknown provider is `billing.E001`.

**Adding a real provider** (Stripe, Razorpay, Paddle...) is one module in `providers/` that implements the interface, plus an entry in `providers.PROVIDERS`. The module docstring in `base.py` lists what each method must do. In short: `create_checkout` returns a redirect to the processor's hosted checkout with the invoice number in its metadata; `parse_webhook` verifies the signature on `POST /api/billing/webhook/` and returns a `PaymentEvent`; billing applies it idempotently, so redelivered webhooks are harmless. Card data only ever lives at the processor: this backend stores the processor's reference and a display label such as "Visa ending 4242". With `manual`, the webhook URL answers 404 `webhooks_not_supported`.

**Orders and invoices.**
- **Quote, then order.** `POST /api/app/billing/quote/` prices an order without saving anything; `POST /api/app/billing/orders/` saves it, issues the invoice and starts the provider's checkout.
- **Invoices** are numbered `{BILLING_INVOICE_PREFIX}-{year}-{00001}` from a per-year counter, and have line items, a tax line, and the statuses draft, open, paid and void. Tax is `BILLING_TAX_RATE` (0 until tax registration) under `BILLING_TAX_LABEL`, or a function named by `BILLING_TAX_HOOK`, called as `(org, subtotal)` and returning `(label, rate, amount)`. `…/invoices/{id}/print/` is a printable HTML page (print or save as PDF from the browser); there is no PDF library.
- **New plan.** With no paid plan of that kind in force, the plan starts when the invoice is paid.
- **Renewal.** Buying the plan already in force (in either period) extends it from the current expiry, so no paid time is lost.
- **Upgrade or change.** A different plan starts at once when paid. The order carries a prorated credit for the unused part of the current plan (amount paid × days left ÷ days in the term, at most the new price), and the old plan ends with reason `changed`. Whether an order is new, a renewal or an upgrade is decided again when it is paid, in case something changed in between.
- **Lite.** The 60-day pass can only be bought without a paid VOD plan in force, and does not renew.
- **Top-ups.** Bandwidth packs add to the current month; storage packs add until the plan ends. They need a paid VOD plan in force, and are priced at that plan's overage rate.
- **Seats.** A plan's `seats` limit counts members plus pending invitations. Invitations and accepts beyond it are refused with 409 `seat_limit_reached`. With both a VOD and a live plan, the larger limit applies.

**Metering.**
- **Periods.** Bandwidth is metered per month of the plan, starting on the plan's start date (a plan bought on 9 March resets on the 9th). The free trial is one period.
- **Sources.** The hourly `rollup_usage` Beat task writes `UsageDaily` (bandwidth from `apps.analytics.ingest.bandwidth_bytes`, storage from the library) for every organization with a plan, then checks thresholds. Today's bandwidth is read live, so the meters are never more than a flush behind.
- **Warnings.** At 80 % and 100 % (`usagePolicy.warnAt`) of bandwidth or storage, the owners and billing members get one email per threshold per period, and the dashboard shows a banner. Crossing several thresholds at once sends only the highest.
- **Overage.** It is never charged. The Billing page shows an estimate at the plan's overage rates (`overage` in plans.json), so far and projected to the end of the month.
- **Grace.** Playback keeps working up to `usagePolicy.bandwidthGracePercent` (20 %) over the month's bandwidth. Past that, new playback sessions are refused with `bandwidth_exhausted` until a top-up or the next month; sessions already playing continue. Storage past the limit blocks new uploads only.
- **Expiry.** The daily `expire_plans` Beat task ends lapsed plans and emails the owners and billing members 7 days and 1 day before a plan ends, once per end date.

**Dashboard API** (`/api/app/billing/`, Manage billing: Owner, Admin and Billing): `catalog/`, `summary/` (plans in force with meters, overage estimate, warnings, seats, open invoices), `usage/` (daily history), `quote/`, `orders/`, `invoices/`, `invoices/{id}/`, `…/cancel/`, `…/confirm/`, `…/print/`, `transactions/` and `payment-methods/`. `/api/app/me/` carries this month's bandwidth, the limits with top-ups, and the banner warnings for every member.

**Support.** The dashboard's Support page opens tickets (`/api/app/support/tickets/`, with `{id}/`, `messages/` and `resolve/`). Each ticket emails `SUPPORT_NOTIFY_EMAILS` and a copy to the requester; staff answer in the Django admin, which emails the requester. The page also has troubleshooting guides, tutorials linking the docs site, and *Book a demo* (`DEMO_CALENDAR_URL`, falling back to `NEXT_PUBLIC_DEMO_CALENDAR_URL`, then the contact form).

**Settings:** `PAYMENT_PROVIDER`, `BILLING_BANK_DETAILS`, `BILLING_SELLER_ADDRESS`, `BILLING_INVOICE_PREFIX`, `BILLING_INVOICE_DUE_DAYS`, `BILLING_TAX_RATE`, `BILLING_TAX_LABEL`, `BILLING_TAX_HOOK`, `BILLING_NOTIFY_EMAILS`, `SUPPORT_NOTIFY_EMAILS` and `DEMO_CALENDAR_URL` (see [.env.example](.env.example)).

## Marketing site

The site in [frontend/apps/site](frontend/apps/site) is a Next.js static export: `pnpm build` writes plain HTML to `out/`, which any static host or the nginx container can serve. After the build, [scripts/check-links.mjs](frontend/apps/site/scripts/check-links.mjs) fails it if any internal link, sitemap URL or Open Graph image is missing.

**Where to edit what**

| What | Where |
| --- | --- |
| Prices, limits, plan features, trial, Lite pass | [plans.json](plans.json) at the repo root. The backend reads the same file for billing (prices, limits, overage rates, top-up packs and the usage policy). A schema check in `src/lib/pricing.ts` fails the build if a plan is missing a feature or limit. |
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
- **Guides:** Quickstart, Authentication, Playback flow, Uploading, OTPs and policies, Live streaming, Account security, DRM, Analytics, Piracy protection, Webhooks, Rate limits and idempotency, Errors, Player URL parameters, `player.js`, Captions and chapters, WordPress, Moodle and LMS, and Mobile SDKs (preview).
- **Hosts:** the brand name and example hosts come from `brand.json`. Set `DOCS_API_URL` and `DOCS_PLAYER_URL` to change the hosts. Dashboard docs links use `VITE_DOCS_URL`.

**Book a demo and chat.** The floating "Book a demo" button opens `NEXT_PUBLIC_DEMO_CALENDAR_URL` in a modal. With no calendar set, it links to the contact form. The chat launcher supports `none` and `link` (any support URL). An embedded chat widget needs a vendor, which has not been chosen yet.

## DRM and integrations

**DRM providers.** `DRM_PROVIDER` picks one implementation of `DrmProvider` in [apps/license/providers.py](backend/apps/license/providers.py): `get_keys(content_id)` returns the content key, key id and PSSH data for packaging, and `license_proxy(request)` turns a CDM's license challenge into a license.

| `DRM_PROVIDER` | What happens |
| --- | --- |
| `none` (default), `clearkey` | The **Encrypted** tier: AES-128 HLS and ClearKey DASH, keys from `license.ContentKey` |
| `mock` | Deterministic keys (HMAC of `DRM_MOCK_SECRET`, else `SECRET_KEY`) and a fake JSON license. Persistent licenses, so offline can be tested. For tests and local development only: `check --deploy` refuses it (`license.E003`) |
| `pallycon`, `ezdrm`, `axinom`, `buydrm` | Documented stubs. Each lists the `DRM_*` settings a real adapter needs and raises `ProviderNotConfigured`; no vendor API is called. `check --deploy` warns (`license.W001`) and playback stays on the Encrypted tier. An unknown name fails the check (`license.E004`) |

To add a vendor, implement `get_keys` and `license_proxy` in its class and return `True` from `configured()`; nothing else changes.

**Packaging.** With a configured provider, the packaging worker stores a DRM key row per video and package (`wrapping="drm"`, content id `{video}-v{version}-{cenc|cbcs}`) and runs Shaka Packager with raw-key encryption:
- **DASH:** `--protection_scheme cenc` with Widevine and PlayReady PSSH boxes.
- **HLS:** `--protection_scheme cbcs` for FairPlay, with an `skd://` key URI.

DRM key rows are never released by the ClearKey or AES-128 key endpoints. Without a provider, packaging is unchanged. A DRM-packaged video has no unprotected fallback: if the provider goes away, its sessions are refused with `drm_unavailable` (503) until it is back or the video is re-packaged. The command lines are unit-tested in `apps/videos/tests/test_encoding.py`.

**Playback.** The session response has an `encryption` label ("Encrypted" or "DRM (Widevine, PlayReady, FairPlay)") and a `drm` block: `provider`, `systems`, `licenseUrls`, `fairplayCertificateUrl` and `offline`. The player configures Shaka's DRM servers with the session token as `Authorization: Bearer` and loads the FairPlay certificate, preferring DRM, then ClearKey, then AES-128 HLS.

**License endpoints** (license host, or `/license/` on the API in development):
- `POST /v1/widevine`, `POST /v1/playready`, `POST /v1/fairplay`: the raw CDM challenge (up to 64 KB). The session checks run first, then `provider.license_proxy`. Answers `503 drm_unavailable` without a provider, `403 drm_not_enabled` when the video isn't packaged for that system, and `502 license_failed` when the provider fails.
- `GET /v1/fairplay/certificate`: the Apple certificate uploaded on the Security page (stored encrypted), as `application/pkix-cert`.
- FairPlay is refused with `402 plan_feature_unavailable` on plans that exclude it (the trial does).

**Offline.** `offline: {"allowed": true, "rentalSeconds": n}` in an OTP or policy (3600 to 31536000 seconds, default 7 days) needs a provider with persistent licenses, a plan with `offline`, and a DRM-packaged video. Otherwise a request is refused with `offline_unavailable` (or `402 plan_feature_unavailable`); a policy's offline is dropped quietly so one policy can serve every video. A license requested with `?offline=1` is persistent; the rental starts at the first persistent license, and later licenses carry the time left until it runs out (`rental_expired`). With the mock provider this is fully implemented and tested ([apps/license/tests/test_drm.py](backend/apps/license/tests/test_drm.py)).

**Mobile SDKs (preview).**
- React Native: [frontend/packages/mobile-sdk-react-native](frontend/packages/mobile-sdk-react-native). Flutter: [sdks/flutter/vaultstream_player](sdks/flutter/vaultstream_player).
- Each has a WebView player (OTP and `playbackInfo` props, the same player profile and theme, an event bridge mirroring `player.js`), a typed native player API, an offline API (`download`, `listDownloads`, `deleteDownload`, `rentalExpiry`) that reports "not implemented", and an app integrity hook. Each has a README.
- **Integrity:** `POST /v1/playback/integrity` (session token as Bearer or `sessionToken`) records an `app_integrity` security event with the verdict `unverified` while `APP_INTEGRITY_MODE=stub`. Verdicts are sent through the player (a new `integrity` `player.js` command), so the app never handles the session token.
- The Flutter package can't be built or tested in this repository's CI, which has no Flutter SDK.

**WordPress plugin** ([integrations/wordpress/vaultstream](integrations/wordpress/vaultstream), PHP 8.1+, GPL-2.0-or-later):
- `[vaultstream id="VIDEO_ID" player="3" ttl="600" watermark="off" ratio="4:3" title="..."]` and a dynamic block that shares the render callback.
- Gets a fresh OTP per page view, from the API with the stored secret (option with autoload off, never printed) or from the site owner's own endpoint. Never caches OTPs, and sets `DONOTCACHEPAGE`.
- Watermarks with the WordPress user's name, email and ID. Settings page with capability and nonce checks; output escaped; translatable.
- Tests: `composer install && vendor/bin/phpunit` in the plugin folder (they stub the few WordPress functions used). `readme.txt` is in the WordPress format.

**Moodle and other LMSs.** No plugin code: the docs page `/lms` and the dashboard's Integrations page describe a Moodle URL resource that opens a small watch page on your server, which mints the OTP with the learner's details.

**Dashboard.** **Integrations** (`/app/integrations`) has WordPress (install, settings, shortcode examples), Moodle and LMS, and the React Native and Flutter SDKs marked "Preview". **Security › iOS/Safari playback** shows the DRM provider, its systems and the FairPlay status. The docs have DRM, WordPress, Moodle and LMS, and Mobile SDKs pages.

**Settings:** `DRM_PROVIDER`, `DRM_MOCK_SECRET`, the `DRM_PALLYCON_*`, `DRM_EZDRM_*`, `DRM_AXINOM_*` and `DRM_BUYDRM_*` vendor settings, and `APP_INTEGRITY_MODE` (all commented out in [.env.example](.env.example)).

**Not yet.** Real vendor adapters (no paid vendor chosen), DRM for live streams, the native mobile players, offline downloads in the SDKs, and integrity verdict verification.

## Testing

- **Backend:** `pytest` in `backend/`. Notable suites:
  - `apps/core/tests/test_tenant_isolation.py` walks every `/api/app/` and `/v1/` route with a second organization's session and API key, in every method, and checks that none of Demo Academy's records can be read, listed or changed.
  - `apps/playback/tests/test_hot_paths.py` holds the query budgets of the OTP and session endpoints (`django_assert_max_num_queries`).
- **Unit and component tests:** `cd frontend && pnpm test` (Vitest). The dashboard and player also run axe in jsdom; colour contrast is not checked there.
- **End-to-end tests** live in `frontend/e2e` (Playwright, `@vaultstream/e2e`).
  - Run: `cd frontend && pnpm --filter @vaultstream/e2e e2e`. Install a browser first with `pnpm --filter @vaultstream/e2e exec playwright install chromium`, or use an installed Chrome with `E2E_CHANNEL=chrome`.
  - The suite starts whatever is not already running: the API on :8000 (`config.settings.local`; run `python manage.py seed_demo` first), the dashboard on :5173, the player on :5174 and the site on :3000. Override the URLs with `E2E_API_URL`, `E2E_DASHBOARD_URL`, `E2E_PLAYER_URL` and `E2E_SITE_URL`.
  - It runs two projects, `desktop-chrome` and `mobile` (Pixel 7). Traces are kept on failure; open the report with `pnpm --filter @vaultstream/e2e e2e:report`.
  - Flows: sign-in and signup, the video library, player studio, webhooks and the delivery log, a manual billing order, the piracy CSV, the marketing home, pricing and tools, the player (OTP, playback, watermark, heartbeats, a refused embed) and keyboard-only use.
  - The full upload-to-playback flow (`tests/pipeline.spec.ts`) needs the Docker Compose stack (or the [native stack](#run-the-full-stack-natively-on-windows-no-docker)) and ffmpeg; enable it with `E2E_PIPELINE=1`. `E2E_FFMPEG` points at an ffmpeg that is not on the PATH (for example `.tools\ffmpeg\bin\ffmpeg.exe`), `E2E_CLIP_SECONDS` sets the clip length (default 6) and `E2E_SCREENSHOT_DIR` saves a screenshot of the playing video. Set `E2E_MAILPIT_URL=http://localhost:8025` to finish the signup email check. CI runs both in the `e2e` job.

## Accessibility

Vaultstream targets WCAG 2.1 AA.
- `frontend/e2e/tests/a11y.spec.ts` runs axe-core (WCAG 2.0 and 2.1, A and AA) on the site home, pricing and a tool page; the dashboard overview, videos, player studio and billing; and the player. The site and dashboard are checked in light and dark mode, at desktop and phone sizes. A failing check attaches the axe JSON to the Playwright report.
- `tests/keyboard.spec.ts` and the player tests check keyboard-only use: the skip link, menus, the phone drawer and the player menus.
- Results, fixes and known issues are in [docs/accessibility.md](docs/accessibility.md).
- Use the `text-success-strong`, `text-warning-strong` and `text-danger-strong` tokens for status text. The plain `success`, `warning` and `danger` colours are for fills and icons only.

## Performance budget

- **Marketing site.** [apps/site/lighthouserc.json](frontend/apps/site/lighthouserc.json) runs Lighthouse CI (desktop preset, median of 3 runs) on the home, pricing, DRM, a tool and the developers page. It fails below 95 in performance, accessibility, best practices or SEO, at an LCP over 2 s, a CLS over 0.05, more than 330 KB of script or 130 KB of fonts. `lighthouserc.mobile.json` runs the mobile preset with the performance and LCP checks as warnings only (mobile LCP is about 3.2 to 3.7 s today). The `lighthouse` CI job is advisory (`continue-on-error`) because shared runners' CPU varies.
- **Fonts.** The site build preloads the fonts the first paint uses (`scripts/preload-fonts.mjs`), and `packages/ui/src/styles/fonts.css` has metric-matched fallbacks, so text and prices do not shift when the web fonts arrive.
- **Dashboard.** `vite build` is followed by `scripts/check-size.mjs`, which fails the build over 475 KB gzip of initial JS, 130 KB for the entry chunk or 150 KB for any lazy route chunk.
- **Player.** 150 KB gzip, excluding Shaka (checked by its build).

## Load test

[loadtest/](loadtest/README.md) has a Locust test for the OTP and playback session endpoints at a target of 1,000 requests a second, with the request mix, the setup command (`python manage.py loadtest_setup`), the topology it needs and the query budget. Only a local smoke run has been done so far; its numbers are in that README.

## Security hardening

- **Headers.** The production settings send HSTS (2 years, preload) and secure cookies; every environment sends a CSP from django-csp with `frame-ancestors 'none'` and `X-Frame-Options: DENY`. The nginx config ([infra/nginx/nginx.conf](infra/nginx/nginx.conf)) adds HSTS on HTTPS and a CSP for the dashboard under `/app/`. The player is meant to be framed, so its embed rules are enforced per OTP (domain whitelist), not by `frame-ancestors`.
- **Tenant isolation** is tested route by route (see [Testing](#testing)).
- **Rate limits on sign-in.** django-axes locks an email and IP pair after 5 failures; allauth limits failed logins (`400 too_many_login_attempts`), password reset requests and signups (429). Tests cover all three.
- **Audit log.** Sign-ins, password changes and resets, two-factor changes, API keys, webhooks, policies, security settings, restores, original-file downloads, data exports and organization deletion are recorded. Entries are written to every organization the person belongs to for account-level events.
- **Secrets** come only from the environment. In production, populate it from a secret store (for example AWS Secrets Manager or SSM Parameter Store through the task definition); nothing is read from files in the repo. The production settings do not load without `DJANGO_SECRET_KEY` and `PLAYBACK_INFO_SIGNING_KEY`, and `check --deploy` runs in CI.
- **Known gaps.** The Terraform skeleton does not yet set response headers on CloudFront, and the nginx CSP has not been checked in a browser.

## Data export and deletion (GDPR)

Under **Settings, Organization**:
- **Export your data** (owners and admins; `POST /api/app/organization/exports/`) builds a ZIP of JSON files in the background: the organization, members and invitations, and every record it owns (videos, captions, chapters, players, policies, live streams and chat, analytics findings, invoices, tickets, the audit log), with a `manifest.json`. Secrets (key hashes, tokens, certificates, content keys) are left out. The person who asked gets an email; the file can be downloaded for 7 days (`exports/{id}/download/`, audit-logged) and is then deleted by the hourly `purge_trash` task. One export every 10 minutes.
- **Delete organization** (owners; `POST /api/app/organization/delete/` with `{"confirm": "<name>"}`) stops everything at once: the organization is deactivated, API keys revoked and webhooks disabled. The `purge_organization` task then deletes every video file, live recording, export, analytics event and record. Paid invoices and their payments are kept, because tax law requires it, on an anonymous "Deleted organization" with no members; an organization without invoices is deleted entirely.

## Build phases

| Phase | Scope | Status |
| --- | --- | --- |
| 1 | Repo scaffold: apps, settings, tenancy, Celery, Channels, Docker, design system, Storybook, CI | Done |
| 2 | Marketing site: header, footer, home, features, pricing, solutions, contact, FAQ, glossary | Done |
| 3 | Auth, organizations, roles, trial provisioning | Done |
| 4 | Upload pipeline, transcode and packaging, video library, video drawer | Done |
| 5 | OTP API, playback session, player, watermark, captions, embed, `player.js` SDK | Done |
| 6 | API keys, full REST API, webhooks, policies, docs site | Done |
| 7 | Analytics ingest (ClickHouse), dashboards, piracy tracker | Done |
| 8 | Live streaming, chat, polls, recording to VOD | Done |
| 9 | Billing, usage metering, top-ups, invoices, team seats, support | Done |
| 10 | Free tools | Done |
| 11 | Multi-DRM adapter, mobile SDK stubs, WordPress plugin | Done |
| 12 | Hardening: e2e, load test, accessibility audit, performance budget, security review, GDPR export and delete | Done |

## Version pins

The frontend pins the majors named in the build spec: React 19, MUI 7 / MUI X 8, Tailwind 4, Vite 6, Storybook 8.6, Next.js 15 and TypeScript 5.9. Newer majors exist. Upgrade them deliberately, one at a time.
