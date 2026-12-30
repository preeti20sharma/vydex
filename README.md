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
  packages/player-sdk   player.js: lets the customer's page control the player
infra/              Docker Compose, nginx, MediaMTX, ClickHouse schema, Terraform (AWS)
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
python manage.py seed_demo         # demo org + three users (see below)
uvicorn config.asgi:application --reload --port 8000
```

**No Docker, Postgres or Redis?** Use `config.settings.local` (SQLite in `backend/db.sqlite3`, in-memory cache, Celery tasks run inline, emails printed to the console). It is enough to sign in and click through the dashboard; uploads still need object storage and the media tools.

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
docker compose -f infra/docker-compose.yml --profile frontend up -d          # + dashboard, player and site
docker compose -f infra/docker-compose.yml --profile proxy up -d             # + nginx on :8080
docker compose -f infra/docker-compose.yml exec web python manage.py migrate
docker compose -f infra/docker-compose.yml exec web python manage.py seed_demo
```

## Demo accounts

`seed_demo` creates the organization **Demo Academy** with:

| Email | Role | Password |
| --- | --- | --- |
| demo@vaultstream.dev | Owner | `vaultstream-demo-2026` |
| uploader@vaultstream.dev | Uploader | `vaultstream-demo-2026` |
| analyst@vaultstream.dev | Analyst | `vaultstream-demo-2026` |

Demo Academy is on the Growth plan for a year and has one pending invitation (`new.editor@vaultstream.dev`, Admin). A second user, `trial@vaultstream.dev` (same password), owns **Tara's account**, which is on the free trial, so you can see the trial banner and limits. All demo addresses are already verified. Demo Academy also has a small library: nested folders, tags and seven videos covering every status, one of them in trash. These are records only, with no media files, so they have no posters and cannot be played. Upload a real file to see the pipeline.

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
| License service | http://localhost:8001 (Docker) |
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

`make check` runs both. CI also migrates and seeds a real Postgres, runs `check --deploy` against the production settings, verifies that `schema.yml` is current, and builds the Docker images.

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
- **Organizations and the trial.** Each new signup gets an organization named after them ("Ada's account") and a free trial whose terms come from the `trial` block of [plans.json](plans.json): 30 days, 5 GB of bandwidth, 10 GB of storage, up to 4 videos, 3 team seats, and every feature. A person gets one trial: organizations they create later start without a plan. Lapsed trials are marked expired by the `expire_plans` Celery beat task. The sidebar meters show live storage and video counts; bandwidth reads zero until metering arrives with analytics and billing.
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

Segments are 4 seconds. Content keys exist only in Postgres (`license.ContentKey`), wrapped with `FIELD_ENCRYPTION_KEY` (Fernet) or AWS KMS (`KMS_KEY_ID`). They are never written to a bucket. The HLS key URI points at `{LICENSE_URL}/v1/keys/{kid}`, which the license service serves to players with a valid session. `check --deploy` fails if neither key setting is configured (`license.E001`) or if the Fernet key is invalid (`license.E002`). Storage counts the source and both packages. Widevine, FairPlay and PlayReady are not used.

**Library.**
- **Folders** nest up to 8 levels.
- **Tags:** up to 20 per video.
- **Search** matches title, video ID or file name. Filters cover status, folder, tag and upload date, and you can sort by date, name or size.
- **Views:** grid or list. The list supports bulk move, tag, untag and trash.
- **Trash** keeps a video for 7 days. Then the hourly `purge_trash` task deletes it with its files. That task also clears uploads abandoned for more than 2 days. A video in trash still counts toward storage, and restoring it checks the plan's limits.
- **Video drawer** (`/app/videos?video={id}`): title and description save when you leave the field, while trash, delete forever and Swap IDs ask for confirmation first. A poster can be uploaded (JPEG or PNG, up to 5 MB) or picked from a frame.

**Local uploads.** With Docker, uploads go to MinIO. The browser gets presigned URLs for `localhost:9000` through `AWS_S3_PUBLIC_ENDPOINT_URL`, and `minio-init` applies the CORS rules in [infra/minio/cors.json](infra/minio/cors.json). The pipeline test `apps/videos/tests/test_pipeline_real.py` runs the real tools end to end against an in-process S3. It then decrypts an HLS segment and checks the DASH key id. It runs in CI and is skipped where the binaries are missing.

## Playback

1. Your server calls `POST /v1/videos/{id}/otp` with `Authorization: Apisecret <key>` and gets `{otp, playbackInfo}`. Optional fields include `ttl`, `annotate` (watermark), `whitelisthref` (allowed domains) and `ipGeo`. When `annotate` is left out, the viewer's `email`, `name` or `userId` (the first one sent) moves over the video; send `annotate: []` for no watermark. The key needs the `otpCreator` level or higher; create one in the dashboard under **Developers** (owners and admins only). It is shown once.
2. The page embeds `{PLAYER_URL}/v1/?otp=...&playbackInfo=...` in an iframe with `allow="autoplay; fullscreen; encrypted-media"`.
3. The player trades the OTP for a session at `POST /v1/playback/session`. The OTP is tied to the first viewer's IP address and browser, so a copied link does not play.
4. Manifests and captions come from the API. Segments redirect to signed storage URLs, or come from CloudFront when it is configured. Keys come only from the license service.

Chrome, Edge and Firefox play DASH with ClearKey through Shaka Player. Safari and iOS play the HLS package. ClearKey and AES-128 stop casual downloading but not a determined attacker, and no browser setup here blacks out screen recordings. The service does not use Widevine, FairPlay or PlayReady; the moving watermark is what makes a recording traceable.

**Registered websites.** Owners and admins list the organization's websites under **Security** (`/api/app/security/sites/`). Once the list has an entry, every video plays only there, including through links that are already shared; a link's own list can narrow it further. While the list is empty, videos play on any site and the dashboard warns about it. Dashboard previews skip the rule.

**Embed codes without a server.** The **Embed** tab of a video makes an iframe code that works for 1 to 365 days, optionally only on the websites you list and with a moving watermark. Anyone who can open the page can watch, so use one link per viewer (above) for paid content. The code is shown once. Revoking it stops new plays; people already watching can finish.

**Captions and chapters.** In a video's **Subtitles** tab, upload an SRT or WebVTT file (up to 2 MB) or write captions by hand, then edit, hide or delete a track and pick the default. In **Chapters**, add a start time and title for each part. Viewers get marks on the seek bar and a chapter menu. A track with no captions in it is not offered to viewers.

**`player.js`.** Load `{PLAYER_URL}/v1/player.js` (under 2 KB gzipped) on the page with the iframe, then `Vaultstream.getInstance(iframe)` plays, pauses, seeks, changes speed or quality, and reports `ready`, `play`, `pause`, `timeupdate`, `ended`, `error` and `qualitychange`. The **Embed** tab has code to copy, and the full list is in [the docs](frontend/apps/docs/docs/player-sdk.md). `pnpm build` writes the file next to the player; the dev server builds it on request. The global's name comes from `playerGlobal` in `brand.json`.

To try it, open a Ready video in the dashboard and click **Preview**. In production, the media bucket needs a CORS rule that allows `GET` from any origin (`*`): after the redirect, browsers send `Origin: null`. With `config.settings.local`, the API also answers license requests at `/license/v1/`, so no second process is needed.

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

**Book a demo and chat.** The floating "Book a demo" button opens `NEXT_PUBLIC_DEMO_CALENDAR_URL` in a modal. With no calendar set, it links to the contact form. The chat launcher supports `none` and `link` (any support URL). An embedded chat widget needs a vendor, which has not been chosen yet.

## Build phases

| Phase | Scope | Status |
| --- | --- | --- |
| 1 | Repo scaffold: apps, settings, tenancy, Celery, Channels, Docker, design system, Storybook, CI | Done |
| 2 | Marketing site: header, footer, home, features, pricing, solutions, contact, FAQ, glossary | Done |
| 3 | Auth, organizations, roles, trial provisioning | Done |
| 4 | Upload pipeline, transcode and packaging, video library, video drawer | Done |
| 5 | OTP API, playback session, player, watermark, captions, embed, `player.js` SDK | In progress: OTP API, sessions, player, watermark, preview, embed codes, caption and chapter editors and `player.js` done; automatic captions and player themes to do |
| 6 | API keys (done, with the dashboard page), full REST API, webhooks, policies, docs site | Planned |
| 7 | Analytics ingest (ClickHouse), dashboards, piracy tracker | Planned |
| 8 | Live streaming, chat, polls, recording to VOD | Planned |
| 9 | Billing, usage metering, top-ups, invoices, team seats | Planned |
| 10 | Free tools | Planned |
| 11 | Mobile SDK stubs, WordPress plugin | Planned |
| 12 | Hardening: e2e, load test, accessibility audit, performance budget | Planned |

## Version pins

The frontend pins the majors named in the build spec: React 19, MUI 7 / MUI X 8, Tailwind 4, Vite 6, Storybook 8.6, Next.js 15 and TypeScript 5.9. Newer majors exist. Upgrade them deliberately, one at a time.
