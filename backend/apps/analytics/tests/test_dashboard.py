"""Analytics tabs, filters, plan gating, the public analytics API, tenancy and the demo seed."""

from __future__ import annotations

from datetime import timedelta
from typing import Any

import pytest
from django.core.management import call_command
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import Organization, User
from apps.analytics import ingest, piracy
from apps.analytics.models import (
    BlockedEntity,
    PiracyFinding,
    PlaybackEvent,
    SecurityEvent,
    WatchTimeRule,
)
from apps.billing.models import Subscription
from apps.billing.services import start_trial
from apps.core.tenancy import tenant_context
from apps.developers.services import create_key
from apps.videos.models import Folder, Video, VideoStatus

from .conftest import APP, prow, srow

pytestmark = pytest.mark.django_db
TABS = ("overview", "bandwidth", "videos", "views", "watch-time", "devices", "blocked")


def set_plan(org: Organization, plan_id: str) -> None:
    Subscription.unscoped.filter(organization=org).update(plan_id=plan_id, excluded_features=[])


@pytest.fixture
def library(plan: Organization) -> dict[str, Any]:
    """Two videos (one in a folder) with a day of playback, and a refused session."""
    with tenant_context(plan):
        folder = Folder.objects.create(name="Course")
        lesson = Video.objects.create(
            title="Lesson", status=VideoStatus.READY, duration=12, folder=folder
        )
        intro = Video.objects.create(title="Intro", status=VideoStatus.READY, duration=60)
    now = timezone.now()
    common = {"ts": now, "device": "desktop", "browser": "Chrome", "os": "Windows"}
    rows = [
        prow(plan.pk, event="start", video_id=lesson.public_id, user_id="u1", country="IN",
             session_id="a", **common),
        prow(plan.pk, event="heartbeat", video_id=lesson.public_id, user_id="u1", position=6,
             watched_ms=10_000, bytes_estimate=4000, session_id="a", **common),
        prow(plan.pk, event="ended", video_id=lesson.public_id, user_id="u1", position=12,
             session_id="a", **common),
        prow(plan.pk, event="start", video_id=intro.public_id, user_id="u2", country="US",
             session_id="b", **common),
        prow(plan.pk, event="heartbeat", video_id=intro.public_id, user_id="u2", position=1,
             watched_ms=3_000, bytes_estimate=1000, session_id="b", **common),
    ]  # fmt: skip
    ingest.persist(rows, [srow(plan.pk, "domain_not_allowed", user_id="u3", ts=now)])
    return {"folder": folder, "lesson": lesson, "intro": intro}


def test_overview(owner_client: APIClient, library: dict[str, Any]) -> None:
    body = owner_client.get(f"{APP}analytics/overview/").json()
    assert body["gated"] is False
    data = body["data"]
    assert data["empty"] is False
    totals = data["totals"]
    assert (totals["views"], totals["viewers"], totals["bandwidth_bytes"], totals["blocked"]) == (
        2, 2, 5000, 1,
    )  # fmt: skip
    assert totals["storage_bytes"] >= 0
    assert len(data["series"]) == 30
    assert data["series"][-1]["views"] == 2


def test_tabs_and_filters(owner_client: APIClient, library: dict[str, Any]) -> None:
    lesson, folder = library["lesson"], library["folder"]

    def get(tab: str, **params: Any) -> Any:
        return owner_client.get(f"{APP}analytics/{tab}/", params).json()["data"]

    bandwidth = get("bandwidth")
    assert bandwidth["totals"]["bandwidth_bytes"] == 5000
    assert len(bandwidth["rows"]) == 30

    videos = get("videos")["rows"]
    assert [v["title"] for v in videos] == ["Lesson", "Intro"]
    assert videos[0]["completion_rate"] == 1.0
    assert videos[0]["folder"] == "Course"
    assert [v["title"] for v in get("videos", folder=folder.pk)["rows"]] == ["Lesson"]
    assert [v["title"] for v in get("videos", video=lesson.public_id)["rows"]] == ["Lesson"]
    assert [v["title"] for v in get("videos", user_id="u2")["rows"]] == ["Intro"]

    views = get("views")
    assert views["totals"] == {"views": 2, "viewers": 2, "watch_seconds": 13, "completions": 1}
    assert get("views", user_id="u1")["totals"]["views"] == 1

    users = get("watch-time")["rows"]
    assert [(u["user_id"], u["watch_seconds"]) for u in users] == [("u1", 10), ("u2", 3)]

    devices = get("devices")
    assert devices["devices"] == [{"key": "desktop", "views": 2, "watch_seconds": 13, "share": 1.0}]
    countries = {c["key"]: c["views"] for c in devices["countries"]}
    assert countries == {"IN": 1, "US": 1, "unknown": 0}  # heartbeats here carry no country

    blocked = get("blocked")
    assert blocked["total"] == 1
    assert blocked["reasons"][0]["reason"] == "domain_not_allowed"
    assert blocked["reasons"][0]["label"]


def test_video_detail_and_heatmap(owner_client: APIClient, library: dict[str, Any]) -> None:
    lesson = library["lesson"]
    body = owner_client.get(f"{APP}analytics/videos/{lesson.public_id}/").json()["data"]
    assert body["video"]["title"] == "Lesson"
    assert body["totals"]["views"] == 1
    assert body["totals"]["completion_rate"] == 1.0
    assert body["heatmap"] == [
        {"start": 0, "views": 0}, {"start": 5, "views": 1}, {"start": 10, "views": 0},
    ]  # fmt: skip
    assert owner_client.get(f"{APP}analytics/videos/nope/").status_code == 404


def test_filter_errors_and_retention(owner_client: APIClient, library: dict[str, Any]) -> None:
    url = f"{APP}analytics/views/"
    assert owner_client.get(url, {"start": "yesterday"}).json()["code"] == "invalid_date"
    today = timezone.now().date()
    later = (today - timedelta(days=1)).isoformat()
    assert (
        owner_client.get(url, {"start": today.isoformat(), "end": later}).json()["code"]
        == "invalid_range"
    )
    assert owner_client.get(url, {"folder": 99999}).json()["code"] == "folder_not_found"
    assert owner_client.get(url, {"folder": "x"}).status_code == 404
    assert owner_client.get(url, {"video": "nope"}).json()["code"] == "video_not_found"
    long_ago = (today - timedelta(days=200)).isoformat()
    clamped = owner_client.get(url, {"start": long_ago}).json()["data"]["range"]
    assert clamped["clamped"] is True  # the trial keeps 90 days
    assert clamped["start"] == (today - timedelta(days=89)).isoformat()


# ----------------------------------------------------------------------------- gating


def test_starter_plan_gets_samples_and_402s(
    owner_client: APIClient, plan: Organization, library: dict[str, Any], owner: User
) -> None:
    set_plan(plan, "starter")
    for tab in ("watch-time", "blocked"):
        body = owner_client.get(f"{APP}analytics/{tab}/").json()
        assert body["gated"] is True, tab
        assert body["required_plan"] == {"id": "growth", "name": "Growth"}
        assert body["sample"]["rows" if tab == "watch-time" else "reasons"]
        assert "data" not in body
    for path in ("piracy/summary/", "piracy/viewers/"):
        assert owner_client.get(f"{APP}{path}").json()["gated"] is True, path
    assert owner_client.get(f"{APP}piracy/timeline/", {"viewer": "u1"}).status_code == 402
    assert owner_client.get(f"{APP}piracy/export/").status_code == 402
    assert owner_client.get(f"{APP}analytics/overview/").json()["gated"] is False
    assert owner_client.get(f"{APP}analytics/views/").json()["gated"] is False
    rules = owner_client.get(f"{APP}piracy/watch-rules/").json()
    assert rules["gated"] is True
    assert rules["required_plan"] == {"id": "scale", "name": "Scale"}
    body = {"name": "x", "folder_id": library["folder"].pk, "allowed_seconds": 3600}
    response = owner_client.post(f"{APP}piracy/watch-rules/", body, format="json")
    assert response.status_code == 402
    assert response.json()["code"] == "plan_feature_unavailable"

    secret = create_key(plan, "Reader", "viewer", owner).secret
    api = APIClient(HTTP_AUTHORIZATION=f"Apisecret {secret}")
    assert api.get("/v1/analytics/users/u1").status_code == 402
    assert api.get(f"/v1/analytics/videos/{library['lesson'].public_id}").status_code == 200

    today = timezone.now().date()
    clamped = owner_client.get(
        f"{APP}analytics/views/", {"start": (today - timedelta(days=60)).isoformat()}
    ).json()["data"]["range"]
    assert clamped["start"] == (today - timedelta(days=29)).isoformat()


def test_growth_plan_has_piracy_but_not_watch_rules(
    owner_client: APIClient, plan: Organization
) -> None:
    set_plan(plan, "growth")
    assert owner_client.get(f"{APP}analytics/watch-time/").json()["gated"] is False
    assert owner_client.get(f"{APP}piracy/summary/").json()["gated"] is False
    assert owner_client.get(f"{APP}piracy/watch-rules/").json()["gated"] is True


# ----------------------------------------------------------------------------- public API


@pytest.fixture
def reader(plan: Organization, owner: User) -> APIClient:
    secret = create_key(plan, "Reader", "viewer", owner).secret
    return APIClient(HTTP_AUTHORIZATION=f"Apisecret {secret}")


def test_public_video_analytics(reader: APIClient, library: dict[str, Any]) -> None:
    lesson = library["lesson"]
    response = reader.get(f"/v1/analytics/videos/{lesson.public_id}")
    assert response.status_code == 200, response.content
    body = response.json()
    assert body["videoId"] == lesson.public_id
    assert (body["views"], body["viewers"], body["watchSeconds"]) == (1, 1, 10)
    assert body["completionRate"] == 1.0
    assert body["bandwidthBytes"] == 4000
    assert len(body["daily"]) == 30
    assert body["heatmap"][1] == {"start": 5, "views": 1}
    assert reader.get("/v1/analytics/videos/nope").json()["code"] == "video_not_found"
    assert reader.get(f"/v1/analytics/videos/{lesson.public_id}", {"start": "x"}).status_code == 400
    assert APIClient().get(f"/v1/analytics/videos/{lesson.public_id}").status_code == 401


def test_public_user_analytics(
    reader: APIClient, plan: Organization, library: dict[str, Any]
) -> None:
    body = reader.get("/v1/analytics/users/u1").json()
    assert body["userId"] == "u1"
    assert (body["views"], body["watchSeconds"], body["blocked"]) == (1, 10, False)
    assert [v["title"] for v in body["videos"]] == ["Lesson"]
    piracy.block(plan, "user_id", "u1")
    assert reader.get("/v1/analytics/users/u1").json()["blocked"] is True
    missing = reader.get("/v1/analytics/users/nobody")
    assert missing.status_code == 404
    assert missing.json()["code"] == "user_not_found"


def test_public_analytics_cannot_reach_another_organization(
    library: dict[str, Any], other_org: Organization, make_member: Any
) -> None:
    start_trial(other_org)
    their_owner = make_member(other_org, "owner")
    secret = create_key(other_org, "Theirs", "viewer", their_owner).secret
    rival = APIClient(HTTP_AUTHORIZATION=f"Apisecret {secret}")
    response = rival.get(f"/v1/analytics/videos/{library['lesson'].public_id}")
    assert response.status_code == 404
    assert response.json()["code"] == "video_not_found"
    assert rival.get("/v1/analytics/users/u1").status_code == 404


# ----------------------------------------------------------------------------- tenancy


def test_dashboard_analytics_are_tenant_scoped(
    api_client: APIClient, plan: Organization, library: dict[str, Any],
    other_org: Organization, make_member: Any,
) -> None:  # fmt: skip
    start_trial(other_org)
    api_client.force_login(make_member(other_org, "owner"))
    for tab in TABS:
        body = api_client.get(f"{APP}analytics/{tab}/").json()
        assert body["gated"] is False, tab
        data = body["data"]
        if tab in ("videos", "watch-time"):
            assert data["rows"] == [], tab
        elif tab == "devices":
            assert data["devices"] == []
            assert data["countries"] == []
        elif tab == "blocked":
            assert data["total"] == 0
        else:
            totals = data["totals"]
            assert totals["views"] == 0, tab
            assert totals.get("bandwidth_bytes", 0) == 0, tab
    lesson, folder = library["lesson"], library["folder"]
    assert api_client.get(f"{APP}analytics/videos/{lesson.public_id}/").status_code == 404
    for params in ({"video": lesson.public_id}, {"folder": folder.pk}):
        assert api_client.get(f"{APP}analytics/views/", params).status_code == 404
    by_user = api_client.get(f"{APP}analytics/views/", {"user_id": "u1"}).json()["data"]
    assert by_user["totals"]["views"] == 0


# ----------------------------------------------------------------------------- demo seed


@override_settings(DEBUG=True)
def test_seed_demo_analytics_is_idempotent() -> None:
    call_command("seed_demo")
    org = Organization.objects.get(slug="demo-academy")
    counts = (
        PlaybackEvent.objects.filter(org_id=org.pk).count(),
        SecurityEvent.objects.filter(org_id=org.pk).count(),
        PiracyFinding.unscoped.filter(organization=org).count(),
        BlockedEntity.unscoped.filter(organization=org).count(),
        WatchTimeRule.unscoped.filter(organization=org).count(),
    )
    assert counts[0] > 1000
    assert counts[1] > 10
    assert counts[3] >= 3
    assert counts[4] == 1
    viewers = PiracyFinding.unscoped.filter(organization=org).values_list("viewer", flat=True)
    priorities = {piracy.viewer_score(org.pk, v)[1] for v in set(viewers)}
    assert {"low", "medium", "high"} <= priorities
    call_command("seed_demo")
    assert counts == (
        PlaybackEvent.objects.filter(org_id=org.pk).count(),
        SecurityEvent.objects.filter(org_id=org.pk).count(),
        PiracyFinding.unscoped.filter(organization=org).count(),
        BlockedEntity.unscoped.filter(organization=org).count(),
        WatchTimeRule.unscoped.filter(organization=org).count(),
    )
