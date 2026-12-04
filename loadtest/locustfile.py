"""Load test for the two playback hot paths: minting OTPs and starting playback sessions.

See README.md in this folder for the setup, command lines and the topology for 1,000 rps.

Each simulated user is one stream of page views on a customer's site:

1. the customer's server mints an OTP, ``POST /v1/videos/{id}/otp`` with ``Apisecret``;
2. the player in the page starts a session, ``POST /v1/playback/session``.

Task weights (per 100 tasks, roughly):

- 64  page view: plain OTP, then a session (most embeds)
- 19  page view with a viewer watermark and userId (the courses case)
- 10  OTP minted but the player never loads (prefetch, bounced visitors)
-  4  page view on a site that isn't on the OTP's whitelist (refused, 403 domain_not_allowed)
-  3  the player retries with an expired or forged OTP (refused, 401 otp_invalid)

Refusals are expected answers here and count as successes when the code matches.

Configuration (environment variables):

    VS_TARGET         path to the JSON written by `manage.py loadtest_setup` (default:
                      target.json next to this file): {"keys": [...], "videos": [...]}
    VS_API_KEYS       comma-separated API secrets, instead of VS_TARGET
    VS_VIDEO_IDS      comma-separated Ready video ids, instead of VS_TARGET
    VS_PAGE_ORIGIN    origin the "good" embeds claim (default https://learn.example.com)
    VS_RATE           page views per second per user (default 1; each is up to 2 requests)

Each user gets its own viewer IP in X-Forwarded-For (from 198.18.0.0/15, the benchmarking range)
and its own User-Agent, as real viewers do. The target must trust one proxy
(TRUSTED_PROXY_COUNT=1) for those to count, otherwise every session comes from the Locust
host's address and the per-IP playback throttle (PLAYBACK_THROTTLE) caps the run.
"""

from __future__ import annotations

import itertools
import json
import os
import random
from pathlib import Path
from typing import Any

from locust import HttpUser, constant_throughput, events, task

HERE = Path(__file__).resolve().parent
PAGE_ORIGIN = os.environ.get("VS_PAGE_ORIGIN", "https://learn.example.com")
RATE = float(os.environ.get("VS_RATE", "1"))

KEYS: list[str] = []
VIDEOS: list[str] = []
_key_cycle: itertools.cycle[str] | None = None
_viewer_numbers = itertools.count(1)


def _load_target() -> None:
    global _key_cycle
    keys = [k for k in os.environ.get("VS_API_KEYS", "").split(",") if k.strip()]
    videos = [v for v in os.environ.get("VS_VIDEO_IDS", "").split(",") if v.strip()]
    if not keys or not videos:
        path = Path(os.environ.get("VS_TARGET", HERE / "target.json"))
        if not path.exists():
            raise SystemExit(
                f"No target: run `python manage.py loadtest_setup --fake-media` (writes {path}) "
                "or set VS_API_KEYS and VS_VIDEO_IDS."
            )
        data = json.loads(path.read_text())
        keys, videos = keys or data["keys"], videos or data["videos"]
    KEYS[:] = [k.strip() for k in keys]
    VIDEOS[:] = [v.strip() for v in videos]
    _key_cycle = itertools.cycle(KEYS)


@events.init.add_listener
def _on_init(environment: Any, **kwargs: Any) -> None:
    _load_target()


@events.test_start.add_listener
def _check_target(environment: Any, **kwargs: Any) -> None:
    """Fail fast if a key or video doesn't work (wrong host, revoked key, video not Ready)."""
    import requests

    host = environment.host or ""
    response = requests.post(
        f"{host}/v1/videos/{VIDEOS[0]}/otp",
        json={},
        headers={"Authorization": f"Apisecret {KEYS[0]}"},
        timeout=10,
    )
    if response.status_code != 200:
        raise SystemExit(f"OTP check failed: {response.status_code} {response.text[:200]}")


class PageViews(HttpUser):
    """One visitor stream: a customer server minting OTPs and a player starting sessions."""

    wait_time = constant_throughput(RATE)

    def on_start(self) -> None:
        n = next(_viewer_numbers)
        self.ip = f"198.{18 + (n >> 16) % 2}.{(n >> 8) % 256}.{n % 256}"
        self.user_agent = (
            f"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) "
            f"Chrome/131.0 Safari/537.36 LoadTest/{n}"
        )
        assert _key_cycle is not None
        self.secret = next(_key_cycle)

    # ------------------------------------------------------------------ the two endpoints

    def mint(self, body: dict[str, Any], name: str = "POST /v1/videos/{id}/otp") -> Any:
        video = random.choice(VIDEOS)
        with self.client.post(
            f"/v1/videos/{video}/otp",
            json=body,
            headers={"Authorization": f"Apisecret {self.secret}"},
            name=name,
            catch_response=True,
        ) as response:
            if response.status_code != 200:
                response.failure(f"{response.status_code} {response.text[:120]}")
                return None
            return response.json()

    def start_session(
        self,
        minted: dict[str, Any],
        origin: str = PAGE_ORIGIN,
        expect: tuple[int, str | None] = (200, None),
        name: str = "POST /v1/playback/session",
    ) -> None:
        body = {
            "otp": minted["otp"],
            "playbackInfo": minted["playbackInfo"],
            "ancestorOrigins": [origin],
            "referrer": f"{origin}/course/lesson-1",
        }
        with self.client.post(
            "/v1/playback/session",
            json=body,
            headers={"X-Forwarded-For": self.ip, "User-Agent": self.user_agent},
            name=name,
            catch_response=True,
        ) as response:
            status, code = expect
            if response.status_code != status:
                response.failure(f"{response.status_code} {response.text[:120]}")
            elif code is not None and response.json().get("code") != code:
                response.failure(f"expected {code}, got {response.text[:120]}")
            else:
                response.success()

    # ------------------------------------------------------------------ the mix

    @task(64)
    def page_view(self) -> None:
        minted = self.mint({"whitelisthref": "*.example.com, example.com"})
        if minted:
            self.start_session(minted)

    @task(19)
    def page_view_watermarked(self) -> None:
        learner = f"learner-{random.randint(1, 50_000)}"
        minted = self.mint(
            {
                "userId": learner,
                "name": "Ada Learner",
                "email": f"{learner}@example.com",
                "annotate": [
                    {"type": "rtext", "text": "{name} {email} {ip}", "alpha": "0.6",
                     "color": "0xFFFFFF", "size": "15", "interval": "5000"},
                ],  # fmt: skip
                "ttl": 300,
            }
        )
        if minted:
            self.start_session(minted)

    @task(10)
    def otp_only(self) -> None:
        self.mint({"ttl": 600})

    @task(4)
    def embedded_on_another_site(self) -> None:
        minted = self.mint({"whitelisthref": "learn.example.com"})
        if minted:
            self.start_session(
                minted,
                origin="https://copy-site.example.net",
                expect=(403, "domain_not_allowed"),
                name="POST /v1/playback/session (refused: domain)",
            )

    @task(3)
    def forged_otp(self) -> None:
        self.start_session(
            {"otp": "x" * 43, "playbackInfo": "eyJ2aWRlb0lkIjoibm9uZSJ9.bad"},
            expect=(401, "otp_invalid"),
            name="POST /v1/playback/session (refused: bad OTP)",
        )
