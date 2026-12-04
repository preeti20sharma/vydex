# Load test: OTP and playback session endpoints

[Locust](https://locust.io) drives the two requests behind every embed, at a target of
**1,000 requests per second**:

- `POST /v1/videos/{id}/otp`: the customer's server mints an OTP;
- `POST /v1/playback/session`: the player trades it for a session.

[locustfile.py](locustfile.py) simulates streams of page views. The mix, per 100 tasks:

| Weight | Task |
| --- | --- |
| 64 | Page view: an OTP with a domain whitelist, then a session |
| 19 | Page view with a viewer watermark, `userId`, name and email |
| 10 | OTP only, because the player never loads |
| 4 | Embedded on a site that isn't whitelisted: expects `403 domain_not_allowed` |
| 3 | Expired or forged OTP: expects `401 otp_invalid` |

Expected refusals count as successes. A page view is up to two requests, so one user at the default `VS_RATE=1` makes about 1.9 requests a second, and **about 530 users give 1,000 rps**. Each user has its own viewer IP (sent in `X-Forwarded-For`, from the 198.18.0.0/15 benchmarking range) and its own User-Agent.

## Setup

```bash
python -m venv .venv && .venv/bin/pip install -r loadtest/requirements.txt   # Locust, free and open source

cd backend
python manage.py seed_demo
python manage.py loadtest_setup --keys 20 --fake-media      # writes loadtest/target.json (git-ignored)
```

`loadtest_setup` creates 20 OTP-creator API keys in Demo Academy and revokes the keys from earlier runs. Each key has its own OTP bucket of 6,000 a minute (`API_OTP_RATE_PER_MINUTE`), so 1,000 OTPs a second needs at least 10 keys, and the locustfile spreads users across them.

- **`--fake-media`** adds a Ready video, *Load test clip*, with real wrapped content keys but no files. Sessions then run the whole OTP, rules and session path; only the manifests behind them would 404.
- **On a target with real uploads**, pass `--video <id>` for each Ready video instead.
- **To skip the command**, set `VS_API_KEYS` and `VS_VIDEO_IDS`, both comma-separated.

The command refuses to run with `DEBUG` off unless you pass `--allow-production`. Never point it at a database with real customers.

**Target settings.**
- **`TRUSTED_PROXY_COUNT=1`** (production default), so each user's `X-Forwarded-For` counts as its IP. Otherwise every session comes from the Locust host, and the per-IP `PLAYBACK_THROTTLE` (120 a minute) caps the run.
- **`ANALYTICS_BUFFER=true` and `API_USAGE_BUFFER=true`** (production defaults, Redis needed), so neither analytics events nor API usage counters write to the database on the request path.

## Running

```bash
cd loadtest
# Smoke: 20 users for 20 s
locust -f locustfile.py --headless -u 20 -r 20 -t 20s --host http://localhost:8000 --only-summary

# Target: 1,000 rps for 10 minutes, from distributed workers (one process uses one CPU core)
locust -f locustfile.py --master --headless -u 530 -r 50 -t 10m --host https://api.example.com \
       --expect-workers 8 --csv results/run --html results/run.html
locust -f locustfile.py --worker --master-host <master>      # x 8, on 2 or more machines
```

Pass: under 1 % failures; p95 under 150 ms for OTPs and under 250 ms for sessions; a steady request rate.

## Topology for 1,000 rps

This is an estimate from the query budget below. It has not been measured: this repository has no production-like environment.

| Part | Size | Why |
| --- | --- | --- |
| API (`web`) | 4 tasks × 2 vCPU. Each runs `gunicorn -k uvicorn_worker.UvicornWorker -w 4`, or `uvicorn --workers 4` | About 250 rps per task with headroom. A session start is about 5 to 10 ms of Python: OTP lookup, HMAC, rules, JSON |
| Postgres | `db.m7g.large` or larger. Pool `max_size` 20 per process (`prod.py`), so 16 processes × 20 = 320 connections at most; put PgBouncer in front, or lower the pool | A warm session start is 1 indexed query (the video); an OTP is 2 (the key and the video) |
| Redis | `cache.m7g.large`, one primary and a replica | OTPs, sessions, rate-limit buckets, the plan, block and playback caches, and the analytics and API-usage buffers: about 15 commands per page view |
| Celery `default` | 2 workers | Flush analytics (every 5 s) and API usage (every 30 s) |
| Locust | 8 workers on 2 or more machines with 4 vCPU each | One Locust process manages about 150 to 200 rps |

Put the load balancer in the same region, with keep-alive on.

## Query budget (tested)

`backend/apps/playback/tests/test_hot_paths.py` uses `django_assert_max_num_queries` to keep these budgets:

| Request | Queries | Notes |
| --- | --- | --- |
| OTP, production buffers | **2** | API key with its organization, and the video. Before Phase 12 there were 3: every request also updated `ApiUsageDaily` |
| OTP, usage buffer off | 3 | `+` the usage row update |
| Session start, warm | **1** | The video. Before Phase 12 there were 8 (block check, content keys, sprite check, captions, chapters, player profile, and the event insert when unbuffered) |
| Session start, cold | ≤ 18 | The first session of an organization in a minute also checks its plan and bandwidth meter (cached for 60 s) |

**What changed in Phase 12:**
- **Cached hot-path reads** (`apps/playback/caching.py`):
  - content keys per video version (immutable);
  - captions, chapters and the thumbnail flag per video, invalidated by signals and by every bulk update;
  - player profiles per organization.
- **Block check:** "does this organization block anyone?" is cached per blocks version, so organizations with no blocks skip the lookup. A new block applies to the next session at once.
- **API usage counters** go to a Redis hash and are flushed in batches.

The tests check that every cache follows caption, chapter, profile and block changes.

## Results

**Local smoke run** on 2026-12-04, 20 users for 20 s, on a Windows laptop shared with other jobs. The server was one `uvicorn` process with `config.settings.local`: SQLite, in-memory cache, buffers off, `DEBUG` on.

| Request | Requests | Failures | Median | p95 | p99 |
| --- | --- | --- | --- | --- | --- |
| OTP | 282 | 0 | 60 ms | 2,400 ms | 4,000 ms |
| Session | 229 | 0 | 80 ms | 1,200 ms | 2,400 ms |
| Session refused: domain | 19 | 0 | 51 ms | 627 ms | 627 ms |
| Session refused: bad OTP | 7 | 0 | 21 ms | 59 ms | 59 ms |
| **All** | **537** | **0 (0 %)** | **66 ms** | **1,900 ms** | **3,200 ms** |

That is 27.4 requests a second, short of the ~38 the users asked for. One Python process on SQLite was the limit, and the long tail is SQLite write locks (event inserts) plus a busy machine. This run checks that the script and the endpoints work under concurrency. It says nothing about 1,000 rps, which needs the topology above.
