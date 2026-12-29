# Vaultstream: project overview

*Status as of 22 December 2026.*

"Vaultstream" is a placeholder name. The real name, domain and support emails all change in one file, [brand.json](brand.json).

---

## Contents

1. [Summary](#1-summary)
2. [Purpose: the problem it solves](#2-purpose-the-problem-it-solves)
3. [Status at a glance](#3-status-at-a-glance)
4. [How it works](#4-how-it-works)
5. [What has been built](#5-what-has-been-built)
6. [What is pending](#6-what-is-pending)
7. [Technology stack](#7-technology-stack)
8. [Repository layout](#8-repository-layout)
9. [Build history](#9-build-history)
10. [Quality status](#10-quality-status)
11. [How to run it locally](#11-how-to-run-it-locally)
12. [Decisions taken so far](#12-decisions-taken-so-far)
13. [What video protection can and cannot do](#13-what-video-protection-can-and-cannot-do)
14. [Where to read more](#14-where-to-read-more)

---

## 1. Summary

Vaultstream is a software-as-a-service (SaaS) product for hosting videos securely. Here is what it does for a business:

- **Stores and encrypts.** The business uploads its videos, and Vaultstream encrypts them.
- **Controls where videos play.** They play only on the business's own website or app, and only for viewers it allows.
- **Fights piracy.** It helps find people who try to download or leak the videos.
- **Does more than video on demand.** It also offers live streaming, viewer analytics and subscription billing.

It competes in the same market as VdoCipher. None of VdoCipher's branding, text, illustrations or customer names were used.

**Where it stands:**

- All 12 planned build phases are finished and committed to Git on the development computer.
- The whole product runs on a local Windows machine, and the main flows have been tested end to end there. For example, you can upload a video, watch it encrypted and watermarked, and run a live stream with chat.
- It has **not** been deployed to a server.
- It has **no** real payment gateway and **no** paid DRM vendor connected.
- It has had no real customers yet.

---

## 2. Purpose: the problem it solves

**Who it is for:**

- online course sellers and coaching institutes;
- schools and universities;
- companies running internal training;
- media and OTT businesses, sports, healthcare and finance;
- developers building video into their own apps.

The marketing site has a dedicated page for each of these groups.

**The problem.** A video hosted as an unlisted YouTube link, or as a plain MP4 file, is easy to steal:

- browser extensions and download tools can save it;
- the link can be shared freely.

For a business selling paid courses, every leaked copy is lost revenue.

**What Vaultstream does about it:**

| Protection | What it means in practice |
| --- | --- |
| **Encrypted streaming** | The video is cut into small encrypted pieces. There is no single file to download, and the pieces are useless without a key. |
| **One-time playback permission (OTP)** | For each viewer, the business's server asks Vaultstream for a short-lived OTP. The player cannot start without it, so a copied embed code or link stops working. |
| **Key released per session** | The decryption key is given only to a live, checked playback session, never to a plain URL. |
| **Domain lock, IP and country rules** | Videos play only on the websites the business lists, and can be blocked or allowed by country or IP range. |
| **Dynamic watermark** | The viewer's name, email, ID or IP address moves across the picture. If someone screen-records the video, the leak can be traced back to them. |
| **Piracy tracker** | Suspicious viewing (wrong domain, blocked countries, too many sessions and so on) is scored, shown per viewer, and can be blocked automatically. |
| **DRM (Widevine, FairPlay, PlayReady)** | The strongest, "Hollywood-grade" protection. In some browsers it also shows a black screen to screen recorders. **The interface is built, but it needs a paid DRM vendor** (see [section 6](#6-what-is-pending)). |

---

## 3. Status at a glance

| Area | Status |
| --- | --- |
| Customer dashboard (web app) | ✅ Built |
| Sign-up, login, two-factor authentication, teams and roles | ✅ Built |
| Video upload and processing | ✅ Built, tested end to end |
| Encrypted playback and the video player | ✅ Built, tested end to end |
| Developer API, webhooks and security policies | ✅ Built |
| Analytics and piracy tracker | ✅ Built |
| Live streaming with chat, polls, DVR and recording | ✅ Built, tested end to end |
| Billing, plans, usage limits and support tickets | ✅ Built (payment by manual bank transfer only) |
| Marketing website and 6 free tools | ✅ Built (testimonials and stories are sample content) |
| Documentation website | ✅ Built |
| Security, privacy (GDPR) and quality hardening | ✅ Built |
| Runs natively on Windows without Docker | ✅ Built |
| DRM (Widevine, FairPlay, PlayReady) | 🟡 Interface only; needs a paid vendor |
| Mobile SDKs (React Native, Flutter) | 🟡 Preview: a web-view player only |
| WordPress plugin | 🟡 Built, never run (PHP is not installed here) |
| Blocking screen recording | 🔴 Discussed; decision pending |
| Real payment gateway | 🔴 Not chosen |
| Production deployment | 🔴 Not started |

---

## 4. How it works

### Video on demand

```
 Business uploads a video (dashboard or API)
          │
          ▼
 Processing (background workers)
   • checks the file and makes versions from 240p up to 4K, plus audio and thumbnails
   • encrypts them (HLS with AES-128, and DASH with CENC)
   • stores only the encrypted pieces in object storage (S3)
          │
          ▼
 A viewer opens a lesson on the business's website
   1. The business's server asks the Vaultstream API for an OTP for this viewer
   2. The page embeds the Vaultstream player with that OTP
   3. The player starts a playback session; Vaultstream checks domain, IP,
      country, plan and usage limits
   4. The license service hands the decryption key to that session only
   5. The video plays with the viewer's watermark; the player sends heartbeats
      that feed analytics and the piracy tracker
```

### Live streaming

```
 OBS / vMix ──RTMP or SRT──► MediaMTX ──► transcoder (1080p/720p/480p/360p)
                                              │
                                              ▼
                                encrypted HLS pieces in S3
                                              │
            same OTP → session → key flow as videos ──► player with chat and polls
                                              │
                                 when the broadcast ends ──► recorded as a normal video
```

---

## 5. What has been built

### 5.1 Customer dashboard

This is the web app the paying business uses. Its pages:
- Overview, Videos and Player Studio;
- Live, Analytics, Piracy tracker and Security;
- Developers (API keys and webhooks) and Integrations;
- Team, Billing, Support and Settings.

It has light and dark modes and works on phones.

### 5.2 Accounts, organizations and teams

- **Sign-up and login:**
  - an email verification code, and password reset;
  - two-factor authentication with an authenticator app;
  - "Sign in with Google" and "Sign in with Microsoft" (these need client IDs set up).
- **Login protection:** lockout after 5 failed attempts, and rate limits on sign-up and password reset.
- **Organizations:** the system is multi-tenant. Each customer's data is fully isolated, and one person can belong to several organizations.
- **Roles:** Owner, Admin, Uploader, Analyst and Billing, each with its own permissions.
- **Team members:** invitations, with a per-plan seat limit.
- **Free trial:** 30 days with no card. It includes 5 GB of bandwidth and up to 4 videos, with every feature except FairPlay.
- **Audit log:** records sign-ins, password and 2FA changes, API keys, webhooks, policy changes, downloads, exports and deletions.

### 5.3 Video library and processing

- **Upload:** from the browser straight to storage, or through the API. Progress shows live in the dashboard.
- **Library:** folders, a video details drawer, and trash with restore.
- **Processing:** runs on background workers. It makes H.264 versions from 240p to 2160p (4K), plus separate audio and thumbnails. It packages both formats:
  - HLS, encrypted with AES-128;
  - DASH, encrypted with CENC.
- **Encryption keys:** every video gets its own key. Keys are stored wrapped (encrypted) with Fernet or AWS KMS.
- **Captions:**
  - upload SRT or VTT files;
  - or generate them automatically with Whisper. This is open source and runs on our own servers; it is switched off by default.
- **Chapters**, and an original-file download for owners (recorded in the audit log).

### 5.4 Secure playback and the player

- **OTP API.** Dynamic OTPs are made per viewer and carry the viewer's name, email or ID for the watermark. They have an expiry. Static "quick embed" OTPs are also available.
- **Playback sessions and license service.** Keys go only to a valid session. Media passes through a proxy, with an optional CloudFront CDN mode.
- **Rules:**
  - a domain whitelist;
  - IP and country allow or block lists;
  - saved security policies;
  - watch-time rules that cap how long a viewer may watch.
- **The player** is our own React player built on Shaka Player, kept under 150 KB:
  - **Watermark:** moving and dynamic, drawn on a canvas that is hidden from page scripts.
  - **Player Studio profiles:** colours, logo, controls and the list of speeds.
  - **Playback features:** captions, chapters, resume, and full keyboard support.
  - **URL options:** autoplay (muted), loop, controls, lite mode, start time, speed, colour, caption language and theme.
- **player.js SDK:** lets the business's page control the player and listen to its events.
- **Heartbeats:** the player reports viewing activity, which feeds analytics and piracy detection.

### 5.5 Developer platform

- **Public REST API (`/v1`):** API keys come in four levels: viewer, otpCreator, uploader and editor.
- **Rate limits** (per key, Redis-based), and **idempotency keys** so a repeated request is safe.
- **Webhooks:**
  - signed to the Standard Webhooks spec;
  - retried, and switched off automatically after repeated failures;
  - shown in a delivery log;
  - protected against server-side request forgery (SSRF).
- **API reference:** a full OpenAPI spec, published on the docs site. The dashboard shows code samples in 6 languages.

### 5.6 Analytics and piracy tracker

- **Analytics:** views, watch time, devices, bandwidth and per-viewer watch time. They use ClickHouse in production and plain SQL locally.
- **Piracy tracker:**
  - a rules engine scores each viewer and shows a timeline of their sessions;
  - it can block offenders automatically;
  - it exports to CSV.

### 5.7 Live streaming

- **Ingest:**
  - RTMP and SRT, so OBS, vMix and hardware encoders all work;
  - received by MediaMTX (open source);
  - transcoded to 1080p, 720p, 480p and 360p.
- **Two latency modes:**
  - normal, about 12 to 20 seconds behind the encoder;
  - low, about 3 to 6 seconds behind.
- **DVR:** viewers can rewind during the broadcast, up to 4 hours back.
- **Recording:** each broadcast is recorded automatically and becomes a normal encrypted video.
- **Chat** can be anonymous, signed-in only, or off. Moderators can delete messages, mute viewers, set slow mode and clear the chat.
- **Polls and quizzes** with live results. Quiz answers are revealed only when the moderator chooses.
- **Health monitoring:** bitrate, frame rate, keyframe interval and viewer count, shown live on the dashboard.
- **Protection and limits:** live streams get the same protection as videos (OTP, domain lock, watermark). Each plan sets a concurrent-viewer limit.

### 5.8 Billing, plans, usage and support

- **Plans** all live in one file, [plans.json](plans.json), which both the website and the backend read. Draft prices are in USD, billed quarterly or yearly.

  | Catalog | Plans |
  | --- | --- |
  | Video hosting with DRM | Starter (from $72 a quarter), Growth, Scale, Pro, Premium, Enterprise (on request) |
  | Live streaming | Live Starter (from $297 a quarter), Live Growth, Live Scale, Live Enterprise |
  | Streaming without DRM | Stream Starter (from $42 a quarter), Stream Growth, Stream Scale, Stream Enterprise |
  | Other | A 60-day Lite pass ($39) and top-up packs for bandwidth and storage |

- **Orders and invoices:**
  - numbered invoices with a tax hook and a printable invoice page;
  - renewals that keep any unused time;
  - upgrades with a prorated credit.
- **Payment:**
  - **Manual (the default):** the invoice shows bank-transfer details, and staff mark it paid in the admin panel.
  - **Fake:** for testing only.
  - **A real gateway** (Stripe, Razorpay, Paddle and so on) means adding one module. The interface for it is ready.
- **Usage metering:** bandwidth, storage and live hours.
  - Warnings go out by email and as a dashboard banner at 80% and 100%.
  - There is 20% grace on bandwidth. After that, new playback stops until a top-up or the next month.
  - Overage is **never** charged automatically.
- **Support:** tickets with email notifications, and staff reply from the admin panel. There are also troubleshooting guides and a "Book a demo" link.

### 5.9 Marketing website

- **Format:** a static Next.js website.
- **Pages:**
  - the home page;
  - 12 feature pages and 8 solution pages;
  - 3 pricing pages;
  - comparisons, FAQ, glossary, customer stories, about, developers, affiliate and contact;
  - the privacy policy and terms.
- **Forms:** the contact and affiliate forms use Cloudflare Turnstile, a free spam check.
- **SEO:** a sitemap, social-share images, and a link checker that fails the build on broken links.
- **6 free tools** that run entirely in the visitor's browser:
  - a VOD bandwidth calculator and a live bandwidth calculator;
  - a video compressor;
  - an AI caption generator (Whisper, running in the browser);
  - an HLS stream tester and a DASH stream tester.
- **Placeholder content:** testimonials, customer stories, logos, headline numbers and comparison scores are **fictional placeholders**. Each one is marked "Sample content".

### 5.10 Documentation website

Built with Docusaurus. It has guides covering:
- quickstart, authentication, playback flow, uploading, OTPs and policies;
- live streaming, account security, DRM, analytics, piracy protection and webhooks;
- rate limits, errors, player options, `player.js`, and captions and chapters;
- WordPress, Moodle and other LMSs, and mobile SDKs.

It also has a full API reference, generated from the OpenAPI spec.

### 5.11 DRM, SDKs and integrations

- **DRM interface:**
  - a vendor plugs in by implementing two methods;
  - stubs exist for PallyCon, EZDRM, Axinom and BuyDRM;
  - a mock provider is used for testing, including offline "rental" licenses;
  - packaging for Widevine, PlayReady and FairPlay is ready;
  - an Apple FairPlay certificate can be uploaded on the Security page.
- **React Native SDK and Flutter SDK (preview):**
  - a player in a web view, with events;
  - the native-player and offline-download functions exist but answer "not implemented".
- **App integrity endpoint:** a placeholder that records "unverified" for now.
- **WordPress plugin:**
  - a shortcode and an editor block;
  - a fresh OTP on every page view;
  - a watermark with the logged-in WordPress user's details.
- **Moodle and other LMSs:** setup is documented. There is no plugin code.

### 5.12 Security, privacy and quality hardening

- **Tenant isolation:** an automated test walks all 300+ API routes and checks that one customer can never see another customer's data.
- **Security basics:**
  - security headers (HSTS, content security policy, no framing of the dashboard) and secure cookies;
  - secrets read only from the environment;
  - a deployment check in CI.
- **GDPR:**
  - an organization can export all its data as a ZIP file;
  - an organization can delete itself, which purges every file and record. Paid invoices are kept, anonymised, because tax law requires it.
- **Accessibility:** the target is WCAG 2.1 AA, checked with automated (axe) and keyboard tests.
- **Performance budgets:** Lighthouse CI checks the website, and size limits apply to the dashboard and player bundles.
- **Testing tools:** a load-test script (Locust) for the 1,000 requests a second target, and end-to-end browser tests (Playwright).

### 5.13 Runs natively on Windows (no Docker)

A setup script downloads pinned, checksum-verified open-source tools into `.tools/`:
- FFmpeg;
- Shaka Packager;
- MediaMTX;
- the Versity S3 gateway;
- Redis 8.12 for Windows.

Start, stop and status scripts run the whole stack: the API, workers, scheduler, storage, the live server, the dashboard, the player, the website and the docs.

---

## 6. What is pending

### 6.1 Needs a business decision (and possibly money)

| Item | Why it matters | Today | Options |
| --- | --- | --- | --- |
| **DRM vendor** | Gives the strongest protection, makes playback work on Safari and iOS (FairPlay), and gives a black screen to screen recorders in supported browsers. FairPlay also needs an Apple Developer account and a FairPlay certificate. | Interface and stubs only. Videos play on the "Encrypted" tier (AES-128 and ClearKey), which is secure against downloading but not against screen recording. | PallyCon, EZDRM, Axinom, BuyDRM or others. All are paid. |
| **Screen-recording protection** | Customers selling courses ask for it. See [section 13](#13-what-video-protection-can-and-cannot-do). | Discussed; nothing built. | **A:** a DRM vendor (website). **B:** free options: block recording inside the mobile apps (Android `FLAG_SECURE`, iOS capture detection), a desktop app that hides the video from recorders, and the existing watermark. **C:** both. Plus a per-course setting: "website" or "app only". |
| **Payment gateway** | Needed for card and UPI payments and automatic renewals. | Manual bank transfer, with staff marking invoices paid. | Stripe, Razorpay, Paddle or others. Adding one is one module. |
| **Support chat widget** | The website's chat button can only open a link today. | Link only. | Any chat vendor. |
| **Final brand name and domain** | "Vaultstream" is a placeholder. | Set in [brand.json](brand.json). | Change one file. |
| **Final prices** | The prices are drafts. | Set in [plans.json](plans.json). | Edit one file. |
| **Hosting** | Needed to go live. | A Terraform skeleton for AWS (S3, KMS, ElastiCache, ECR). | AWS as sketched, or another provider. |

### 6.2 Not built yet

- **Production deployment.** Servers, domain, SSL, real email sending, backups, monitoring and alerting are all still to do. The Terraform skeleton has never been applied.
- **DRM for live streams.** Live is AES-128 only.
- **Low-latency HLS partial segments (LL-HLS).** Low-latency mode works with short whole segments instead.
- **Native Android and iOS SDKs.** Only the React Native and Flutter web-view previews exist.
- **Offline downloads inside mobile apps.** The backend side is ready, tested with the mock DRM provider.
- **App integrity verification** (Google Play Integrity, Apple App Attest). Only a placeholder exists.
- **Single sign-on for customer teams** (SAML or OIDC, with SCIM provisioning).
- **Per-plan monthly limits on AI captions.** Captions work, but the monthly minutes are not counted.
- **Multiple languages.** Everything is in English only.
- **A Moodle or LMS plugin.** Setup is documented only.
- **A desktop app that hides video from screen recorders.** Depends on the decision in 6.1.

### 6.3 Built but never run on this machine

- **The Docker Compose stack.** The native Windows stack was used instead.
- **ClickHouse analytics.** Locally, analytics use SQL.
- **PostgreSQL.** The local database is SQLite. CI is set up to run against Postgres.
- **The WordPress plugin and its PHP tests.** PHP is not installed.
- **The Flutter SDK.** Flutter is not installed.
- **Anything that needs real credentials:**
  - a real DRM vendor or payment gateway;
  - real email sending (SMTP);
  - Google and Microsoft sign-in (client IDs);
  - Cloudflare Turnstile with real keys;
  - CloudFront CDN mode and AWS KMS.
- **GitHub Actions CI on the latest work.** That work has not been pushed (see 6.7).
- **The upload and live end-to-end tests after the 17 December port change.** All services were checked to respond on the new ports, but those two full tests were not re-run.

### 6.4 Promised on the pricing page but not fully delivered

The pricing pages list some features that are not (or not fully) in the software yet. **Either build these or change the pricing text before launch.**

| Pricing page says | Reality today |
| --- | --- |
| Multi-DRM (Widevine, FairPlay, PlayReady) on every plan | Needs a vendor. AES-128 and ClearKey encryption today. |
| Android, iOS, React Native and Flutter SDKs | React Native and Flutter previews only. |
| Encrypted offline downloads | Backend ready; mobile apps not. |
| Mobile app integrity checks (rooted devices, emulators) | Placeholder only. |
| AI captions per month | Captions work; the monthly limit is not enforced. |
| Single sign-on (SAML, OIDC, SCIM) | Not built. |
| Multi-CDN delivery | One optional CDN (CloudFront). |
| DRM on live streams | Not built. |
| Chat support, uptime SLA, response times | Business commitments, not software. No chat vendor yet. |

### 6.5 Known gaps found in testing

- **Mobile page speed.** On phones, the website scores 61 to 92 for performance, with the main content appearing in 3.2 to 3.7 s against a 2 s target. Desktop passes every budget.
- **Load.** Only a local smoke test has been run: 27 requests a second with 0 failures. The 1,000 requests a second target has never been tested; it needs a production-like setup, which is described in [loadtest/README.md](loadtest/README.md).
- **Accessibility:**
  - the usage meter bars have low colour contrast;
  - the moving logo strip on the home page has no pause button;
  - some pages have not had an automated audit yet: the dashboard's Analytics, Piracy, Live, Developers and Settings pages, and the website's solution pages and four of the tools.

  Details are in [docs/accessibility.md](docs/accessibility.md).
- **Security:**
  - the Terraform skeleton does not yet set security headers on CloudFront;
  - the nginx content security policy has not been checked in a real browser.

### 6.6 Before launch (content, legal, configuration)

- **Placeholder content.** Replace the fictional testimonials, customer stories, logos, headline numbers and comparison scores. Then switch off the "Sample content" labels.
- **Legal and billing details:**
  - have the privacy policy and terms reviewed by a lawyer;
  - set up tax (the tax rate is 0 until registration), plus the bank details and seller address for invoices.
- **Credentials and secrets.** Set up real email (SMTP), Turnstile keys, Google and Microsoft sign-in apps, and production secrets in a secret store.
- **Brand.** Rename it in `brand.json`.

### 6.7 Housekeeping

- **Nothing recent is on GitHub.**
  - The 10 commits since the first one exist only on the development computer; GitHub has only the first commit.
  - This was deliberate: we push only when asked.
- **Some changes are not committed.**
  - The port change from 17 December, which moved Vaultstream to its own ports so it doesn't clash with other local projects, touches 5 files.
  - Also uncommitted: a Next.js generated file and a VS Code workspace file.
- **The README is out of date.** Its Windows section still lists the old ports (8000 and 5173) instead of the new ones (8010, 5183 and 5184).
- **Test data.** The local demo database holds leftover test data: test videos, test live streams and test API keys.

---

## 7. Technology stack

| Layer | Technology |
| --- | --- |
| Backend API | Python, Django 5.2, Django REST Framework, Django Channels (WebSockets) |
| Background jobs | Celery workers and Celery Beat (scheduler), with Redis |
| Sign-in | django-allauth (headless), TOTP two-factor, django-axes (lockout) |
| Database | PostgreSQL in production; SQLite locally |
| Analytics store | ClickHouse in production; SQL locally |
| Storage | Any S3-compatible storage: AWS S3 in production, Versity S3 gateway locally |
| Video processing | FFmpeg and Shaka Packager |
| Live streaming | MediaMTX (RTMP and SRT ingest) and FFmpeg |
| Auto captions | faster-whisper (open source, self-hosted) |
| Dashboard | React 19, MUI v7, Tailwind CSS v4, Vite |
| Player | React and Shaka Player, under 150 KB |
| Marketing website | Next.js 15 (static export) |
| Docs website | Docusaurus |
| Mobile SDKs | React Native and Flutter (web-view previews) |
| WordPress plugin | PHP 8.1+ |
| Infrastructure | Docker Compose, nginx, Terraform skeleton for AWS, GitHub Actions CI |
| Testing | pytest, Vitest, Playwright, axe-core, Lighthouse CI, Locust |

---

## 8. Repository layout

```
vydex/
├── backend/                   Django project: API, workers, live, billing, license service
│   ├── apps/                  accounts, analytics, billing, core, developers, license,
│   │                          live, playback, support, videos
│   ├── workers/               background jobs (video pipeline, live, captions)
│   └── config/settings/       local, native (Windows), production settings
├── frontend/                  pnpm workspace
│   ├── apps/dashboard/        customer dashboard
│   ├── apps/player/           video player
│   ├── apps/site/             marketing website and free tools
│   ├── apps/docs/             documentation website
│   ├── packages/              shared UI, API client, player.js SDK, React Native SDK
│   └── e2e/                   Playwright end-to-end tests
├── sdks/flutter/              Flutter SDK (preview)
├── integrations/wordpress/    WordPress plugin
├── infra/                     Docker Compose, nginx, MediaMTX, ClickHouse, Terraform
├── loadtest/                  Locust load test
├── scripts/native/            setup, start, stop and status scripts for Windows
├── docs/                      accessibility report
├── plans.json                 every plan, price, limit and feature (shared by site and backend)
├── brand.json                 brand name, domain and emails (one place to rename)
└── README.md                  full technical documentation
```

---

## 9. Build history

| Phase | Scope | Commit |
| --- | --- | --- |
| 1 | Repository scaffold: apps, settings, multi-tenancy, Celery, Channels, Docker, design system, Storybook, CI | `b389f98` |
| 2 | Marketing website: header, footer, home, features, pricing, solutions, contact, FAQ, glossary | `b389f98` |
| 3 | Authentication, organizations, roles, free trial | `b389f98` |
| 4 | Upload pipeline, transcoding and packaging, video library | `b389f98` |
| 5 | OTP API, playback sessions, player, watermark, captions, embed, `player.js` SDK | `ec228dd` |
| 6 | API keys, full REST API, webhooks, security policies, docs website | `4265823` |
| 7 | Analytics, dashboards, piracy tracker | `4265823` (backend), `43b7866` (frontend) |
| 8 | Live streaming, chat, polls, recording to video | `7361aa8` (backend), `26e4583` (frontend) |
| 9 | Billing, usage metering, top-ups, invoices, team seats, support | `3715ad4` |
| 10 | Free tools on the marketing website | `fc7af34` |
| 11 | DRM interface, mobile SDK previews, WordPress plugin, LMS docs | `1b79875` |
| 12 | Hardening: end-to-end tests, load test, accessibility, performance budget, security review, GDPR | `697174c` |
| After 12 | Full stack running natively on Windows; fix to live stream encryption | `4eb849b` |

All 12 phases are complete.

---

## 10. Quality status

All checks passed at the last commit.

| Check | Result |
| --- | --- |
| Backend unit and integration tests (pytest) | 571 passed, 11 skipped |
| Backend lint, formatting, type checks (ruff, black, mypy) | Pass |
| Database migrations and API schema up to date | Pass |
| Frontend unit and component tests (Vitest) | 317 passed |
| Frontend lint, type checks and builds with size budgets | Pass |
| End-to-end browser tests (Playwright, desktop and phone) | 72 passed, 3 skipped |
| Full upload-to-playback test on the Windows stack | Passed 4 times |
| Live streaming test (go live, chat, health, stop, recording) | Passed; live in 16.5 s |
| Lighthouse, desktop | Pass |
| Lighthouse, mobile | Below target (see 6.5) |
| Load test | Local smoke run only: 27 requests/s, 0 failures |

---

## 11. How to run it locally

On Windows, from the repository folder:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\native\setup.ps1    # first time only: downloads the tools
powershell -ExecutionPolicy Bypass -File scripts\native\start.ps1    # starts everything in the background
powershell -ExecutionPolicy Bypass -File scripts\native\status.ps1   # shows what is running
powershell -ExecutionPolicy Bypass -File scripts\native\stop.ps1     # stops everything
```

The first time, also run `python manage.py seed_demo` in `backend/`. It creates the demo organization and users.

| What | Address |
| --- | --- |
| Customer dashboard | http://localhost:5183/app/ |
| Video player | http://localhost:5184/ |
| Marketing website | http://localhost:3010/ |
| Documentation website | http://localhost:3011/ |
| Backend API | http://localhost:8010/ |
| Admin panel (staff) | http://localhost:8010/admin/ |

**Demo logins** (local only), all with the password `vaultstream-demo-2026`:

| Email | Role |
| --- | --- |
| demo@vaultstream.dev | Owner |
| uploader@vaultstream.dev | Uploader |
| analyst@vaultstream.dev | Analyst |

**A quick tour:**
1. Sign in as the owner and upload a video on the **Videos** page. Watch it process.
2. Open the video and copy its embed code.
3. Look at **Player Studio**, **Security** (domain and country rules) and **Analytics**.
4. On the **Live** page, open the sample stream, or create a new one and stream to it from OBS.

---

## 12. Decisions taken so far

| Decision | Reason |
| --- | --- |
| No paid vendor is chosen without approval | Standing instruction. |
| Billing is built as an adapter, with manual payment only | No payment gateway chosen yet. |
| DRM is built as an interface with stubs | No DRM vendor chosen yet. |
| Open-source, self-hostable tools wherever possible | Avoids lock-in and running costs: MediaMTX, FFmpeg, Shaka Packager, Whisper, the free Cloudflare Turnstile. |
| Redis 8.12 for Windows instead of Garnet | Garnet sometimes lost queued jobs under load, which left uploads stuck at "queued". |
| Versity S3 gateway instead of MinIO for local storage | MinIO no longer offers its binaries for download. |
| Vaultstream runs on its own local ports (8010, 5183, 5184, 3010, 3011) | Other projects on the same computer use the default ports. |
| Commits stay local and are not pushed until asked | Standing instruction. |
| Nothing is copied from VdoCipher | Standing instruction. All text, design and sample content are original. |

---

## 13. What video protection can and cannot do

This is the most common question from customers, so it is worth being clear.

- ✅ **Downloading is stopped.** The video is encrypted in pieces, and the key goes only to a checked, short-lived session. Download tools and browser extensions get nothing usable.
- ✅ **Sharing the link or embed code is stopped.** OTPs expire, and the domain lock refuses other websites.
- ✅ **Leaks can be traced.** The moving watermark shows who was watching, so a screen recording points back to its source.
- ⚠️ **A website alone cannot block screen recording.**
  - Only DRM with hardware security shows a black screen to recorders. That works in Safari on Mac and iOS, Edge on Windows, and Chrome on Android, and in Chrome on Windows only on some machines. It does not work in Chrome or Firefox on Mac, or in Firefox on Windows.
  - This needs a paid DRM vendor.
- ✅ **Mobile and desktop apps can block recording.** The Android and iOS apps can block or detect it, and a desktop app can hide its window from screen recorders.
  - This is why the "app only" option is being considered for high-value courses.
- ❌ **Nothing can stop someone filming the screen with a phone camera.** That is why the watermark matters.

---

## 14. Where to read more

| Document | What it covers |
| --- | --- |
| [README.md](README.md) | Full technical documentation: setup, architecture, every API and setting |
| [plans.json](plans.json) | All plans, prices, limits and features |
| [brand.json](brand.json) | Brand name, domain and emails |
| [.env.example](.env.example) | Every configuration setting |
| [docs/accessibility.md](docs/accessibility.md) | Accessibility results and known issues |
| [loadtest/README.md](loadtest/README.md) | Load-test plan, the production setup needed for 1,000 requests/s, local results |
| Documentation website (http://localhost:3011/) | Customer-facing guides and API reference |
