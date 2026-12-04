"""Piracy rules, scoring, auto-block, blocks, the concurrent limit and the tracker API."""

from __future__ import annotations

import csv
import io
from datetime import timedelta
from typing import Any

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import Organization, User
from apps.analytics import ingest, piracy
from apps.analytics.models import (
    BlockedEntity,
    PiracyFinding,
    PiracySettings,
    ViewerAction,
    WatchTimeRule,
)
from apps.core.models import AuditLog
from apps.core.tenancy import tenant_context
from apps.videos.models import Folder, Video

from .conftest import APP, Packaged, beat, device, mint, play, prow, srow, start

pytestmark = pytest.mark.django_db


@pytest.fixture
def emitted(monkeypatch: pytest.MonkeyPatch) -> list[tuple[str, str, dict[str, Any]]]:
    """Webhook events, as ``(org_id, event, payload)``."""
    calls: list[tuple[str, str, dict[str, Any]]] = []

    def emit(org_id: Any, event: str, payload: dict[str, Any], **_: Any) -> list[Any]:
        calls.append((str(org_id), event, payload))
        return []

    monkeypatch.setattr("apps.developers.webhooks.emit", emit)
    return calls


def configure(org: Organization, **values: Any) -> PiracySettings:
    return piracy.save_settings(org, values, user=None, request=None)


def findings(org: Organization, rule: str | None = None) -> list[PiracyFinding]:
    rows = PiracyFinding.unscoped.filter(organization=org).order_by("id")
    return list(rows.filter(rule=rule) if rule else rows)


# ----------------------------------------------------------------------------- inline rules


def test_bad_origin_is_refused_recorded_once_an_hour_and_emitted(
    server: APIClient, player: APIClient, packaged: Packaged, plan: Organization,
    emitted: list[Any], django_capture_on_commit_callbacks: Any,
) -> None:  # fmt: skip
    for _ in range(2):
        minted = mint(server, packaged.video, whitelisthref="example.com", userId="u1")
        with django_capture_on_commit_callbacks(execute=True):
            response = start(player, minted, ancestorOrigins=["https://evil.test"])
        assert response.json()["code"] == "domain_not_allowed"
    [finding] = findings(plan, "bad_origin")
    assert finding.blocked
    assert finding.viewer == "u1"
    assert finding.detail == {"refusal": "domain_not_allowed"}
    assert finding.weight == 20
    assert len(emitted) == 1
    org_id, event, payload = emitted[0]
    assert (org_id, event) == (str(plan.pk), "security:blocked")
    assert payload["kind"] == "session"
    assert payload["reason"] == "domain_not_allowed"
    assert payload["userId"] == "u1"
    assert payload["videoId"] == packaged.video.public_id


def test_otp_reuse_is_a_finding(
    server: APIClient, player: APIClient, packaged: Packaged, plan: Organization
) -> None:
    minted = mint(server, packaged.video, userId="u2")
    assert start(player, minted).status_code == 200
    assert start(device(5), minted).json()["code"] == "otp_reused"
    [finding] = findings(plan, "otp_reuse")
    assert finding.ip == "198.51.100.5"


def test_policy_refusals_are_not_findings(
    server: APIClient, player: APIClient, packaged: Packaged, plan: Organization
) -> None:
    minted = mint(server, packaged.video, ipGeo={"ips": ["192.0.2.0/24"]})
    assert start(player, minted).json()["code"] == "ip_not_allowed"
    assert findings(plan) == []


def test_client_signals_on_heartbeats(
    server: APIClient, packaged: Packaged, plan: Organization
) -> None:
    headless = APIClient(
        HTTP_USER_AGENT="Mozilla/5.0 HeadlessChrome/131.0", REMOTE_ADDR="192.0.2.80"
    )
    token = play(server, headless, packaged.video, userId="bot")
    signals = {"devtools": True, "webdriver": True, "encryptedMedia": False}
    assert beat(headless, token, signals=signals).status_code == 200
    assert beat(headless, token, signals=signals).status_code == 200  # no duplicates
    assert sorted(f.rule for f in findings(plan)) == ["devtools", "headless", "no_eme", "webdriver"]
    assert {f.session_id for f in findings(plan)} == {ingest.session_id(token)}
    from apps.analytics.models import SecurityEvent

    assert SecurityEvent.objects.filter(blocked=False).count() == 4


def test_credential_sharing_across_devices(
    server: APIClient, packaged: Packaged, plan: Organization
) -> None:
    configure(plan, sharing_sessions=1)
    one = play(server, device(1), packaged.video, userId="shared")
    assert beat(device(1), one, event="start").status_code == 200
    assert findings(plan) == []
    two = play(server, device(2), packaged.video, userId="shared")
    assert beat(device(2), two, event="start").status_code == 200
    [finding] = findings(plan, "concurrent_sessions")
    assert finding.detail == {"devices": 2, "limit": 1}
    # The same device twice is not sharing:
    assert piracy.check_sharing({"org": str(plan.pk), "userId": "solo"}) is False


def test_concurrent_session_limit(
    server: APIClient, packaged: Packaged, plan: Organization
) -> None:
    configure(plan, concurrent_limit=1)
    first = play(server, device(1), packaged.video, userId="learner")
    again = play(server, device(1), packaged.video, userId="learner")  # same device: fine
    refused = start(device(2), mint(server, packaged.video, userId="learner"))
    assert refused.status_code == 403
    assert refused.json()["code"] == "concurrent_limit"
    assert findings(plan, "concurrent_limit")
    play(server, device(2), packaged.video, userId="someone-else")  # per userId
    # Once the first device has ended its sessions, the other one may play.
    for token in (first, again):
        assert beat(device(1), token, event="ended").status_code == 200
    play(server, device(2), packaged.video, userId="learner")


# ----------------------------------------------------------------------------- periodic rules


def _sessions_from(org: Organization, user: str, places: list[tuple[str, str]]) -> None:
    now = timezone.now()
    ingest.persist(
        [
            prow(org.pk, event="session", user_id=user, ip=ip, country=country,
                 session_id=f"{user}-{n}", ts=now - timedelta(hours=1))
            for n, (ip, country) in enumerate(places)
        ],
        [],
    )  # fmt: skip


def test_many_ips_and_countries(plan: Organization) -> None:
    configure(plan, sharing_ips=2, sharing_countries=1)
    _sessions_from(
        plan, "traveller", [("192.0.2.1", "IN"), ("192.0.2.2", "US"), ("192.0.2.3", "IN")]
    )
    _sessions_from(plan, "homebody", [("192.0.2.9", "IN"), ("192.0.2.9", "IN")])
    assert piracy.run_rules() == 2
    assert piracy.run_rules() == 0  # once a day per userId
    ips = findings(plan, "many_ips")[0]
    assert ips.viewer == "traveller"
    assert ips.detail["count"] == 3
    countries = findings(plan, "many_countries")[0]
    assert countries.detail["countries"] == ["IN", "US"]


def test_license_failures_and_manifest_without_license(plan: Organization) -> None:
    configure(plan, license_failures=3)
    now = timezone.now()
    ingest.persist(
        [
            prow(plan.pk, event="manifest", session_id="ripper", user_id="r", ts=now - timedelta(minutes=10)),
            prow(plan.pk, event="manifest", session_id="viewer", user_id="v", ts=now - timedelta(minutes=10)),
            prow(plan.pk, event="license", session_id="viewer", user_id="v", ts=now - timedelta(minutes=9)),
            prow(plan.pk, event="manifest", session_id="fresh", user_id="f", ts=now - timedelta(minutes=1)),
        ],
        [
            srow(plan.pk, "license_refused", session_id="prober", user_id="p", ts=now - timedelta(minutes=5))
            for _ in range(3)
        ],
    )  # fmt: skip
    assert piracy.run_rules() == 2
    assert [f.viewer for f in findings(plan, "manifest_without_license")] == ["r"]
    [failures] = findings(plan, "license_failures")
    assert (failures.viewer, failures.detail) == ("p", {"failures": 3})


def _course(org: Organization) -> tuple[Folder, Video]:
    with tenant_context(org):
        course = Folder.objects.create(name="Course")
        lesson = Folder.objects.create(name="Lesson", parent=course)
        video = Video.objects.create(title="In a subfolder", folder=lesson, duration=600)
    return course, video


def test_watch_time_rule_with_auto_block(plan: Organization, emitted: list[Any]) -> None:
    course, video = _course(plan)
    rule = WatchTimeRule.unscoped.create(
        organization=plan, name="Course: 2 minutes", folder=course, allowed_seconds=120,
        auto_block=True,
    )  # fmt: skip
    now = timezone.now()
    ingest.persist(
        [
            prow(plan.pk, video_id=video.public_id, user_id="binger", watched_ms=100_000, ts=now),
            prow(plan.pk, video_id=video.public_id, user_id="binger", watched_ms=30_000, ts=now),
            prow(plan.pk, video_id=video.public_id, user_id="casual", watched_ms=60_000, ts=now),
            prow(plan.pk, video_id="elsewhere", user_id="casual", watched_ms=900_000, ts=now),
        ],
        [],
    )
    assert piracy.evaluate_watch_rules(plan) == 1
    assert piracy.evaluate_watch_rules(plan) == 0
    [finding] = findings(plan, "watch_time")
    assert finding.viewer == "binger"
    assert finding.detail["ruleId"] == rule.pk
    assert finding.detail["watchedSeconds"] == 130
    entity = BlockedEntity.unscoped.get(organization=plan)
    assert (entity.type, entity.value, entity.source) == ("user_id", "binger", "watch_rule")


def test_watch_time_rules_need_the_plan(plan: Organization) -> None:
    course, video = _course(plan)
    WatchTimeRule.unscoped.create(organization=plan, name="R", folder=course, allowed_seconds=60)
    ingest.persist([prow(plan.pk, video_id=video.public_id, user_id="u", watched_ms=90_000,
                         ts=timezone.now())], [])  # fmt: skip
    _set_plan(plan, "growth")
    assert piracy.evaluate_watch_rules(plan) == 0


def test_one_org_failing_does_not_stop_the_rules(
    plan: Organization, other_org: Organization, monkeypatch: pytest.MonkeyPatch
) -> None:
    from apps.billing.services import start_trial

    start_trial(other_org)
    configure(plan, sharing_ips=1)
    configure(other_org, sharing_ips=1)
    _sessions_from(plan, "a", [("192.0.2.1", ""), ("192.0.2.2", "")])
    _sessions_from(other_org, "b", [("192.0.2.1", ""), ("192.0.2.2", "")])
    real = piracy.evaluate_watch_rules

    def flaky(org: Organization, now: Any = None) -> int:
        if org.pk == plan.pk:
            raise RuntimeError("boom")
        return real(org, now)

    monkeypatch.setattr(piracy, "evaluate_watch_rules", flaky)
    piracy.run_rules()
    assert findings(other_org, "many_ips")


# ----------------------------------------------------------------------------- scoring


def test_priority_thresholds_and_repeat_cap(plan: Organization) -> None:
    config = piracy.Config()
    assert [config.priority(s) for s in (0, 9, 10, 39, 40, 79, 80)] == [
        "none", "none", "low", "low", "medium", "medium", "high",
    ]  # fmt: skip
    assert piracy.score_rules({"devtools": 5}, config) == 30  # 10 x at most 3
    assert piracy.score_rules({"devtools": 1, "webdriver": 1}, config) == 45
    custom = piracy.Config(weights={"devtools": 50}, low=5, medium=20, high=60)
    assert piracy.score_rules({"devtools": 2}, custom) == 100
    assert custom.priority(20) == "medium"

    for n in range(4):
        piracy.record_finding(plan.pk, "otp_reuse", ctx={"userId": "x"}, dedupe_key=f"k{n}")
    assert piracy.viewer_score(plan.pk, "x") == (75, "medium")
    configure(plan, weights={"otp_reuse": 30})
    assert piracy.viewer_score(plan.pk, "x") == (90, "high")
    old = timezone.now() - timedelta(days=40)
    PiracyFinding.unscoped.filter(organization=plan).update(occurred_at=old)
    assert piracy.viewer_score(plan.pk, "x") == (0, "none")


def test_findings_are_deduplicated(plan: Organization) -> None:
    ctx = {"userId": "x", "ip": "192.0.2.1"}
    assert piracy.record_finding(plan.pk, "devtools", ctx=ctx, dedupe_key="same") is not None
    assert piracy.record_finding(plan.pk, "devtools", ctx=ctx, dedupe_key="same") is None
    from django.core.cache import cache

    cache.clear()  # the database constraint holds without the cache
    assert piracy.record_finding(plan.pk, "devtools", ctx=ctx, dedupe_key="same") is None
    assert len(findings(plan)) == 1


def test_settings_api_validates(owner_client: APIClient, plan: Organization) -> None:
    url = f"{APP}piracy/settings/"
    body = owner_client.get(url).json()
    assert (body["low_threshold"], body["medium_threshold"], body["high_threshold"]) == (10, 40, 80)
    assert body["auto_block"] is False
    assert {r["code"] for r in body["rules"]} == set(piracy.RULES)
    bad = owner_client.put(url, {"low_threshold": 50, "medium_threshold": 20}, format="json")
    assert bad.json()["code"] == "invalid_thresholds"
    unknown = owner_client.put(url, {"weights": {"teleport": 5}}, format="json")
    assert unknown.status_code == 400
    assert "weights" in unknown.json()["details"]
    ok = owner_client.put(
        url, {"weights": {"devtools": 0}, "auto_block": True, "concurrent_limit": 2}, format="json"
    )
    assert ok.status_code == 200, ok.content
    assert piracy.config_for(plan.pk).concurrent_limit == 2
    assert piracy.config_for(plan.pk).weight("devtools") == 0
    assert AuditLog.unscoped.filter(action="security.piracy_settings_changed").count() == 1


# ----------------------------------------------------------------------------- blocking


def test_auto_block_refuses_the_next_session(
    server: APIClient, player: APIClient, packaged: Packaged, plan: Organization,
    emitted: list[Any], django_capture_on_commit_callbacks: Any,
) -> None:  # fmt: skip
    configure(plan, auto_block=True, auto_block_priority="medium", auto_block_hours=2,
              low_threshold=5, medium_threshold=20)  # fmt: skip
    minted = mint(server, packaged.video, whitelisthref="example.com", userId="pirate")
    with django_capture_on_commit_callbacks(execute=True):
        start(player, minted, ancestorOrigins=["https://evil.test"])
    entity = BlockedEntity.unscoped.get(organization=plan)
    assert (entity.type, entity.value, entity.source) == ("user_id", "pirate", "auto")
    assert entity.expires_at is not None
    assert "medium priority (score 20)" in entity.reason
    assert any(p["kind"] == "entity" and p["entity"]["value"] == "pirate" for _, _, p in emitted)
    assert AuditLog.unscoped.filter(organization=plan, action="security.blocked").exists()

    response = start(player, mint(server, packaged.video, userId="pirate"))
    assert response.status_code == 403
    assert response.json()["code"] == "blocked"
    assert start(player, mint(server, packaged.video, userId="honest")).status_code == 200


def test_auto_block_is_off_by_default(
    server: APIClient, player: APIClient, packaged: Packaged, plan: Organization
) -> None:
    for _ in range(3):
        piracy.record_finding(plan.pk, "webdriver", ctx={"userId": "u"}, dedupe_key=str(_))
    assert piracy.viewer_score(plan.pk, "u")[1] == "high"
    assert not BlockedEntity.unscoped.exists()


def test_block_unblock_and_warn_api(
    owner_client: APIClient, server: APIClient, player: APIClient, packaged: Packaged,
    plan: Organization, emitted: list[Any], django_capture_on_commit_callbacks: Any,
) -> None:  # fmt: skip
    url = f"{APP}piracy/blocks/"
    with django_capture_on_commit_callbacks(execute=True):
        created = owner_client.post(
            url, {"type": "ip", "value": "203.0.113.7", "reason": "Ripper"}, format="json"
        )
    assert created.status_code == 201, created.content
    block = created.json()
    assert block["active"] is True
    assert block["created_by"]
    assert emitted[-1][2]["ip"] == "203.0.113.7"
    again = owner_client.post(url, {"type": "ip", "value": "203.0.113.7"}, format="json")
    assert again.json()["id"] == block["id"]  # idempotent
    assert (
        owner_client.post(url, {"type": "ip", "value": "nope"}, format="json").json()["code"]
        == "invalid_ip"
    )

    assert start(player, mint(server, packaged.video)).json()["code"] == "blocked"
    assert [b["id"] for b in owner_client.get(url).json()] == [block["id"]]

    assert owner_client.delete(f"{url}{block['id']}/").status_code == 204
    assert owner_client.get(url).json() == []
    assert len(owner_client.get(url, {"all": "1"}).json()) == 1
    assert start(player, mint(server, packaged.video)).status_code == 200

    warned = owner_client.post(f"{APP}piracy/warn/", {"viewer": "learner-3", "note": "Stop"},
                               format="json")  # fmt: skip
    assert warned.status_code == 201
    kinds = list(ViewerAction.unscoped.filter(organization=plan).values_list("kind", flat=True))
    assert sorted(kinds) == ["block", "unblock", "warn"]
    actions = set(AuditLog.unscoped.filter(organization=plan).values_list("action", flat=True))
    assert {"security.blocked", "security.unblocked", "security.warned"} <= actions


def test_expired_blocks_lapse(plan: Organization) -> None:
    entity = piracy.block(plan, "user_id", "temp", hours=1)
    assert piracy.blocked_entity(plan.pk, "temp", None) == entity
    BlockedEntity.unscoped.filter(pk=entity.pk).update(
        expires_at=timezone.now() - timedelta(minutes=1)
    )
    assert piracy.blocked_entity(plan.pk, "temp", None) is None
    renewed = piracy.block(plan, "user_id", "temp")
    assert renewed.pk != entity.pk
    entity.refresh_from_db()
    assert entity.unblocked_at is not None


# ----------------------------------------------------------------------------- tracker


def _tracker_data(plan: Organization) -> None:
    now = timezone.now()
    for n in range(3):
        piracy.record_finding(plan.pk, "webdriver", ctx={"userId": "=HYPERLINK(1)", "ip": "192.0.2.4"},
                              dedupe_key=f"w{n}", occurred_at=now)  # fmt: skip
    piracy.record_finding(plan.pk, "devtools", ctx={"userId": "curious"}, dedupe_key="d",
                          occurred_at=now)  # fmt: skip
    ingest.persist(
        [prow(plan.pk, event="session", user_id="curious", session_id="c1", ts=now)],
        [srow(plan.pk, "otp_reused", user_id="curious", ts=now)],
    )


def test_summary_viewers_and_timeline(owner_client: APIClient, plan: Organization) -> None:
    _tracker_data(plan)
    summary = owner_client.get(f"{APP}piracy/summary/").json()
    assert summary["gated"] is False
    data = summary["data"]
    assert data["by_priority"] == {"none": 0, "low": 1, "medium": 0, "high": 1}
    assert data["flagged_viewers"] == 2
    assert data["confirmed_piracy"] == 1
    assert data["blocked_sessions"] == 1
    assert data["by_rule"] == {"webdriver": 3, "devtools": 1}

    viewers = owner_client.get(f"{APP}piracy/viewers/").json()["data"]
    assert viewers["count"] == 2
    assert [r["priority"] for r in viewers["rows"]] == ["high", "low"]
    assert viewers["rows"][1]["blocked_sessions"] == 1
    high = owner_client.get(f"{APP}piracy/viewers/", {"priority": "high"}).json()["data"]
    assert [r["viewer"] for r in high["rows"]] == ["=HYPERLINK(1)"]
    found = owner_client.get(f"{APP}piracy/viewers/", {"q": "curi"}).json()["data"]
    assert [r["viewer"] for r in found["rows"]] == ["curious"]

    timeline = owner_client.get(f"{APP}piracy/timeline/", {"viewer": "curious"}).json()
    assert timeline["viewer"] == "curious"
    assert timeline["priority"] == "low"
    assert sorted((i["kind"], i["code"]) for i in timeline["items"]) == [
        ("finding", "devtools"),
        ("session", "session_started"),
    ]
    session = next(i for i in timeline["items"] if i["kind"] == "session")
    assert session["session_id"] == "c1"
    assert session["weight"] == 0
    assert owner_client.get(f"{APP}piracy/timeline/").json()["code"] == "invalid"


def test_csv_export(owner_client: APIClient, plan: Organization) -> None:
    _tracker_data(plan)
    response = owner_client.get(f"{APP}piracy/export/")
    assert response.status_code == 200
    assert response["Content-Type"].startswith("text/csv")
    assert "attachment" in response["Content-Disposition"]
    rows = list(csv.reader(io.StringIO(response.content.decode())))
    assert rows[0][:5] == ["viewer", "user_id", "ip", "priority", "score"]
    assert rows[1][0] == "'=HYPERLINK(1)"  # not a formula in a spreadsheet
    assert rows[1][3] == "high"
    assert len(rows) == 3
    only_low = owner_client.get(f"{APP}piracy/export/", {"priority": "low"})
    assert len(list(csv.reader(io.StringIO(only_low.content.decode())))) == 2


def test_watch_rule_crud(owner_client: APIClient, plan: Organization) -> None:
    course, _ = _course(plan)
    url = f"{APP}piracy/watch-rules/"
    assert owner_client.get(url).json() == {
        "gated": False, "feature": "watchRules", "required_plan": None, "data": {"rules": []},
    }  # fmt: skip
    created = owner_client.post(
        url,
        {"name": " Course cap ", "folder_id": course.pk, "allowed_seconds": 3600},
        format="json",
    )
    assert created.status_code == 201, created.content
    rule = created.json()
    assert rule["name"] == "Course cap"
    assert rule["window_days"] == 180
    assert rule["auto_block"] is False
    assert owner_client.post(url, {"name": "x", "folder_id": 99999, "allowed_seconds": 3600},
                             format="json").status_code == 404  # fmt: skip
    assert owner_client.post(url, {"name": "x", "folder_id": course.pk, "allowed_seconds": 5},
                             format="json").status_code == 400  # fmt: skip
    one = f"{url}{rule['id']}/"
    patched = owner_client.patch(one, {"auto_block": True, "window_days": 30}, format="json")
    assert patched.json()["auto_block"] is True
    assert owner_client.get(one).json()["window_days"] == 30
    assert owner_client.delete(one).status_code == 204
    assert owner_client.get(one).status_code == 404


# ----------------------------------------------------------------------------- permissions


def test_analysts_read_but_cannot_act(
    api_client: APIClient, plan: Organization, make_member: Any
) -> None:
    analyst: User = make_member(plan, "analyst")
    api_client.force_login(analyst)
    assert api_client.get(f"{APP}piracy/blocks/").status_code == 200
    assert api_client.get(f"{APP}piracy/settings/").status_code == 200
    assert api_client.get(f"{APP}piracy/viewers/").status_code == 200
    body = {"type": "user_id", "value": "x"}
    assert api_client.post(f"{APP}piracy/blocks/", body, format="json").status_code == 403
    assert api_client.post(f"{APP}piracy/warn/", {"viewer": "x"}, format="json").status_code == 403
    assert api_client.put(f"{APP}piracy/settings/", {}, format="json").status_code == 403
    assert api_client.get(f"{APP}security/settings/").status_code == 403
    uploader: User = make_member(plan, "uploader")
    api_client.force_login(uploader)
    assert api_client.get(f"{APP}analytics/overview/").status_code == 403


def _set_plan(org: Organization, plan_id: str) -> None:
    from apps.billing.models import Subscription

    Subscription.unscoped.filter(organization=org).update(plan_id=plan_id, excluded_features=[])


def test_cross_org_tracker_access(
    api_client: APIClient, plan: Organization, other_org: Organization, make_member: Any
) -> None:
    from apps.billing.services import start_trial

    _tracker_data(plan)
    course, _ = _course(plan)
    entity = piracy.block(plan, "user_id", "curious")
    rule = WatchTimeRule.unscoped.create(
        organization=plan, name="R", folder=course, allowed_seconds=60
    )
    start_trial(other_org)
    api_client.force_login(make_member(other_org, "owner"))
    assert api_client.get(f"{APP}piracy/viewers/").json()["data"]["count"] == 0
    assert api_client.get(f"{APP}piracy/summary/").json()["data"]["flagged_viewers"] == 0
    timeline = api_client.get(f"{APP}piracy/timeline/", {"viewer": "curious"}).json()
    assert timeline["items"] == []
    assert timeline["blocks"] == []
    export = api_client.get(f"{APP}piracy/export/").content.decode()
    assert len(list(csv.reader(io.StringIO(export)))) == 1
    assert api_client.get(f"{APP}piracy/blocks/", {"all": "1"}).json() == []
    assert api_client.delete(f"{APP}piracy/blocks/{entity.pk}/").status_code == 404
    assert api_client.get(f"{APP}piracy/watch-rules/").json()["data"]["rules"] == []
    for method in ("get", "patch", "delete"):
        response = getattr(api_client, method)(f"{APP}piracy/watch-rules/{rule.pk}/", format="json")
        assert response.status_code == 404, method
    body = {"name": "x", "folder_id": course.pk, "allowed_seconds": 3600}
    assert api_client.post(f"{APP}piracy/watch-rules/", body, format="json").status_code == 404
    assert api_client.get(f"{APP}piracy/settings/").json()["low_threshold"] == 10
    api_client.put(f"{APP}piracy/settings/", {"auto_block": True}, format="json")
    assert piracy.config_for(plan.pk).auto_block is False
    entity.refresh_from_db()
    assert entity.unblocked_at is None
