"""Per-key rate limits, Idempotency-Key, and usage metering on the public API."""

from __future__ import annotations

import uuid
from collections.abc import Callable
from datetime import date, timedelta
from typing import Any

import pytest
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import Organization, User
from apps.core.roles import Role
from apps.developers import ratelimit, usage
from apps.developers.models import ApiKey, ApiUsageDaily
from apps.videos.models import Folder, Video

pytestmark = pytest.mark.django_db
TIGHT = {"default": {"rate": 60, "burst": 3}, "otp": {"rate": 600, "burst": 50}}


# ----------------------------------------------------------------------------- rate limits


def test_responses_carry_rate_limit_headers(viewer: APIClient) -> None:
    first = viewer.get("/v1/videos")
    second = viewer.get("/v1/videos")
    assert first["X-RateLimit-Limit"] == "120"
    assert int(first["X-RateLimit-Remaining"]) == 119
    assert int(second["X-RateLimit-Remaining"]) == 118
    assert 0 < int(second["X-RateLimit-Reset"]) <= 1


@override_settings(API_RATE_LIMITS=TIGHT)
def test_bucket_runs_out_with_429_and_retry_after(viewer: APIClient, editor: APIClient) -> None:
    statuses = [viewer.get("/v1/folders").status_code for _ in range(3)]
    assert statuses == [200, 200, 200]
    limited = viewer.get("/v1/folders")
    assert limited.status_code == 429
    assert limited.json()["code"] == "rate_limited"
    assert limited["Retry-After"] == "1"
    assert limited["X-RateLimit-Remaining"] == "0"
    assert limited["X-RateLimit-Limit"] == "3"
    # Buckets are per key: another key still has its own.
    assert editor.get("/v1/folders").status_code == 200


def test_token_bucket_refills_over_time() -> None:
    with override_settings(API_RATE_LIMITS={"default": {"rate": 60, "burst": 2}}):
        now = 1_000_000.0
        assert ratelimit.take("k", now=now).allowed
        assert ratelimit.take("k", now=now).allowed
        empty = ratelimit.take("k", now=now)
        assert not empty.allowed
        assert empty.retry_after == 1
        assert empty.remaining == 0
        refilled = ratelimit.take("k", now=now + 1.0)  # one token a second
        assert refilled.allowed
        assert refilled.remaining == 0
        full = ratelimit.take("k", now=now + 100)
        assert full.remaining == 1
        assert full.reset == 1
        assert ratelimit.take("other", now=now).remaining == 1


def test_otp_has_its_own_bucket(plan: Organization, owner: User) -> None:
    from apps.developers.tests.conftest import key_client

    client = key_client(plan, "otpCreator", owner)
    response = client.post(f"/v1/videos/{'0' * 32}/otp", {}, format="json")
    assert response.status_code == 404
    assert response["X-RateLimit-Limit"] == "1000"
    assert client.get("/v1/videos")["X-RateLimit-Limit"] == "120"


def test_redis_lua_bucket() -> None:
    """The atomic Lua script, against a real Redis when one is running (CI has one)."""
    import redis
    from django.conf import settings

    client = redis.Redis.from_url(settings.REDIS_URL, socket_connect_timeout=0.5)
    try:
        client.ping()
    except redis.RedisError:
        pytest.skip("Redis is not running")
    key = f"test:ratelimit:{uuid.uuid4().hex}"
    try:
        results = [ratelimit._take_redis(client, key, 1 / 60, 3) for _ in range(4)]
        assert [allowed for allowed, _ in results] == [True, True, True, False]
        assert results[2][1] == pytest.approx(0, abs=0.01)
        assert client.pttl(key) > 0
    finally:
        client.delete(key)
        ratelimit._script = None


# ----------------------------------------------------------------------------- idempotency


def test_same_key_replays_the_first_response(editor: APIClient, plan: Organization) -> None:
    headers: dict[str, Any] = {"HTTP_IDEMPOTENCY_KEY": "create-courses-1"}
    first = editor.post("/v1/folders", {"name": "Courses"}, format="json", **headers)
    assert first.status_code == 201
    assert "Idempotent-Replayed" not in first
    again = editor.post("/v1/folders", {"name": "Courses"}, format="json", **headers)
    assert again.status_code == 201
    assert again["Idempotent-Replayed"] == "true"
    assert again.json() == first.json()
    assert Folder.unscoped.count() == 1
    # Without the header, a second create is a real second request (here: a duplicate name).
    assert editor.post("/v1/folders", {"name": "Courses"}, format="json").status_code == 409


def test_same_key_different_request_is_refused(editor: APIClient, plan: Organization) -> None:
    headers: dict[str, Any] = {"HTTP_IDEMPOTENCY_KEY": "k-1"}
    editor.post("/v1/folders", {"name": "One"}, format="json", **headers)
    mismatch = editor.post("/v1/folders", {"name": "Two"}, format="json", **headers)
    assert mismatch.status_code == 422
    assert mismatch.json()["code"] == "idempotency_mismatch"
    other_path = editor.post("/v1/policy", {"name": "One"}, format="json", **headers)
    assert other_path.status_code == 422
    assert Folder.unscoped.count() == 1


def test_keys_are_per_api_key(keys: Callable[[str], APIClient], plan: Organization) -> None:
    headers: dict[str, Any] = {"HTTP_IDEMPOTENCY_KEY": "shared"}
    keys("editor").post("/v1/folders", {"name": "A"}, format="json", **headers)
    second = keys("editor").post("/v1/folders", {"name": "B"}, format="json", **headers)
    assert second.status_code == 201
    assert "Idempotent-Replayed" not in second


def test_request_in_flight_gets_409(editor: APIClient, plan: Organization) -> None:
    from apps.developers import idempotency

    real_finish = idempotency.finish
    seen: dict[str, Any] = {}

    def finish(claim: idempotency.Claim, response: Any) -> None:
        # While the first request is still being answered, a retry arrives.
        seen["retry"] = editor.post(
            "/v1/folders", {"name": "Slow"}, format="json", HTTP_IDEMPOTENCY_KEY="slow"
        )
        real_finish(claim, response)

    with pytest.MonkeyPatch.context() as mp:
        mp.setattr(idempotency, "finish", finish)
        first = editor.post(
            "/v1/folders", {"name": "Slow"}, format="json", HTTP_IDEMPOTENCY_KEY="slow"
        )
    assert first.status_code == 201
    assert seen["retry"].status_code == 409
    assert seen["retry"].json()["code"] == "idempotency_in_progress"


def test_server_errors_are_not_stored(
    editor: APIClient, plan: Organization, monkeypatch: pytest.MonkeyPatch
) -> None:
    from apps.videos import services

    def boom(*args: Any, **kwargs: Any) -> None:
        raise RuntimeError("database fell over")

    monkeypatch.setattr(services, "create_folder", boom)
    editor.raise_request_exception = False
    failed = editor.post(
        "/v1/folders", {"name": "X"}, format="json", HTTP_IDEMPOTENCY_KEY="retry-me"
    )
    assert failed.status_code == 500
    monkeypatch.undo()
    retried = editor.post(
        "/v1/folders", {"name": "X"}, format="json", HTTP_IDEMPOTENCY_KEY="retry-me"
    )
    assert retried.status_code == 201
    assert "Idempotent-Replayed" not in retried
    key = ApiKey.unscoped.get(level="editor")
    row = ApiUsageDaily.unscoped.get(api_key=key)
    assert (row.requests, row.errors) == (2, 1)


def test_multipart_replays_with_a_new_boundary(
    editor: APIClient, plan: Organization, s3: Any
) -> None:
    import io

    from PIL import Image

    video = Video.unscoped.create(organization=plan, title="V", status="ready", duration=10)

    def poster() -> io.BytesIO:
        buffer = io.BytesIO()
        Image.new("RGB", (320, 180), (1, 2, 3)).save(buffer, "JPEG")
        buffer.seek(0)
        buffer.name = "p.jpg"
        return buffer

    url = f"/v1/videos/{video.public_id}/files"
    first = editor.post(
        url, {"kind": "poster", "file": poster()}, format="multipart", HTTP_IDEMPOTENCY_KEY="p"
    )
    second = editor.post(
        url, {"kind": "poster", "file": poster()}, format="multipart", HTTP_IDEMPOTENCY_KEY="p"
    )
    assert first.status_code == 201
    assert second["Idempotent-Replayed"] == "true"
    assert second.json()["id"] == first.json()["id"]


def test_overlong_idempotency_key(editor: APIClient, plan: Organization) -> None:
    response = editor.post(
        "/v1/folders", {"name": "A"}, format="json", HTTP_IDEMPOTENCY_KEY="k" * 300
    )
    assert response.status_code == 400
    assert response.json()["code"] == "invalid_idempotency_key"


# ----------------------------------------------------------------------------- usage


@override_settings(API_RATE_LIMITS=TIGHT)
def test_usage_is_metered_per_key_and_day(viewer: APIClient, plan: Organization) -> None:
    viewer.get("/v1/folders")
    viewer.get("/v1/folders/999")  # 404
    viewer.get("/v1/folders")
    viewer.get("/v1/folders")  # 429
    row = ApiUsageDaily.unscoped.get()
    assert (row.requests, row.errors, row.throttled) == (4, 2, 1)
    assert row.date == timezone.now().date()


def test_usage_report_fills_every_day(org: Organization, owner: User) -> None:
    from apps.core.tenancy import tenant_context
    from apps.developers.services import create_key

    a = create_key(org, "Alpha", "viewer", owner).key
    b = create_key(org, "Beta", "editor", owner).key
    today = date(2026, 3, 31)
    usage.record(a, 200, day=today)
    usage.record(a, 429, day=today)
    usage.record(b, 500, day=today - timedelta(days=3))
    usage.record(b, 200, day=today - timedelta(days=40))  # outside the window
    with tenant_context(org):
        report = usage.report(today=today)
    assert len(report["total"]) == 30
    assert report["total"][-1] == {"date": today, "requests": 2, "errors": 1, "throttled": 1}
    assert report["totals"] == {"requests": 3, "errors": 2, "throttled": 1}
    assert [k["name"] for k in report["keys"]] == ["Alpha", "Beta"]
    assert report["keys"][1]["totals"]["requests"] == 1
    assert all(len(k["series"]) == 30 for k in report["keys"])


def test_usage_dashboard_endpoint(
    owner_client: APIClient,
    org: Organization,
    other_org: Organization,
    owner: User,
    make_member: Callable[..., User],
) -> None:
    from apps.developers.services import create_key

    key = create_key(org, "Server", "viewer", owner).key
    usage.record(key, 200)
    body = owner_client.get("/api/app/developers/usage/").json()
    assert body["totals"]["requests"] == 1
    assert body["keys"][0]["prefix"] == key.prefix
    assert len(body["total"]) == 30

    rival = APIClient()
    rival.force_login(make_member(other_org, Role.OWNER))
    assert rival.get("/api/app/developers/usage/").json()["totals"]["requests"] == 0
    analyst = APIClient()
    analyst.force_login(make_member(org, Role.ANALYST))
    assert analyst.get("/api/app/developers/usage/").status_code == 403


# ----------------------------------------------------------------------------- usage buffer


@pytest.fixture(params=["memory", "redis"])
def usage_buffer(request: pytest.FixtureRequest, monkeypatch: pytest.MonkeyPatch) -> Any:
    """The usage buffer with its in-process fallback, and with a (fake) Redis."""
    if request.param == "redis":
        import fakeredis

        client = fakeredis.FakeRedis()
        monkeypatch.setattr(usage, "_redis", lambda: client)
    usage.clear()
    with override_settings(API_USAGE_BUFFER=True):
        yield request.param
    usage.clear()


@override_settings(API_RATE_LIMITS=TIGHT)
def test_buffered_usage_writes_nothing_until_flushed(
    usage_buffer: str, viewer: APIClient, plan: Organization, org: Organization
) -> None:
    from apps.core.tenancy import tenant_context

    viewer.get("/v1/folders")
    viewer.get("/v1/folders/999")  # 404
    viewer.get("/v1/folders")
    viewer.get("/v1/folders")  # 429
    assert not ApiUsageDaily.unscoped.exists()
    # The report already counts what is waiting.
    with tenant_context(org):
        assert usage.report()["totals"] == {"requests": 4, "errors": 2, "throttled": 1}

    assert usage.flush() == 1
    row = ApiUsageDaily.unscoped.get()
    assert (row.requests, row.errors, row.throttled) == (4, 2, 1)
    assert usage.pending() == {}
    assert usage.flush() == 0  # nothing left: no double counting

    viewer.get("/v1/folders")  # still throttled
    usage.flush()
    row.refresh_from_db()
    assert (row.requests, row.errors, row.throttled) == (5, 3, 2)
    with tenant_context(org):
        assert usage.report()["totals"]["requests"] == 5


def test_buffered_usage_request_path_makes_no_usage_queries(
    usage_buffer: str, org: Organization, owner: User
) -> None:
    from django.db import connection
    from django.test.utils import CaptureQueriesContext

    from apps.developers.services import create_key

    key = create_key(org, "Busy", "viewer", owner).key
    with CaptureQueriesContext(connection) as queries:
        for _ in range(50):
            usage.record(key, 200)
    assert len(queries) == 0
    usage.flush()
    assert ApiUsageDaily.unscoped.get(api_key=key).requests == 50


def test_buffered_usage_is_scoped_in_report(
    usage_buffer: str, org: Organization, other_org: Organization, owner: User
) -> None:
    from apps.core.tenancy import tenant_context
    from apps.developers.services import create_key

    mine = create_key(org, "Mine", "viewer", owner).key
    theirs = create_key(other_org, "Theirs", "viewer", None).key
    usage.record(mine, 200)
    usage.record(theirs, 200)
    usage.record(theirs, 500)
    with tenant_context(org):
        report = usage.report()
    assert report["totals"]["requests"] == 1
    assert [k["name"] for k in report["keys"]] == ["Mine"]


def test_failed_flush_puts_counts_back(
    usage_buffer: str, org: Organization, owner: User, monkeypatch: pytest.MonkeyPatch
) -> None:
    from apps.developers.services import create_key

    key = create_key(org, "Flaky", "viewer", owner).key
    usage.record(key, 200)
    usage.record(key, 429)

    def broken(*args: Any, **kwargs: Any) -> None:
        raise RuntimeError("database down")

    original = usage._apply
    monkeypatch.setattr(usage, "_apply", broken)
    assert usage.flush() == 0
    assert sum(usage.pending().values()) == 4  # 2 requests, 1 error, 1 throttled
    monkeypatch.setattr(usage, "_apply", original)
    assert usage.flush() == 1
    row = ApiUsageDaily.unscoped.get(api_key=key)
    assert (row.requests, row.errors, row.throttled) == (2, 1, 1)


def test_flush_task_is_scheduled() -> None:
    from config.celery import app

    tasks = {entry["task"] for entry in app.conf.beat_schedule.values()}
    assert "workers.maintenance.flush_api_usage" in tasks
