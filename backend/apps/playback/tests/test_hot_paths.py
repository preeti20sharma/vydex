"""Query budgets for the two hot paths the load test drives (see loadtest/README.md):
``POST /v1/videos/{id}/otp`` and ``POST /v1/playback/session``, plus the caches that keep them
there staying correct when captions, chapters, player profiles or blocks change."""

from __future__ import annotations

from collections.abc import Iterator
from typing import Any

import pytest
from django.test import override_settings
from rest_framework.test import APIClient

from apps.accounts.models import Organization
from apps.analytics import buffer, piracy
from apps.analytics.models import BlockedEntity
from apps.core.tenancy import tenant_context
from apps.developers import usage
from apps.playback import services
from apps.playback.models import PlayerProfile
from apps.videos.models import Subtitle

from .conftest import Packaged
from .test_playback_api import mint, start

pytestmark = pytest.mark.django_db


@pytest.fixture
def production_buffers() -> Iterator[None]:
    """As in production: analytics events and API usage counters are buffered, not written on
    the request path (in-process stand-ins for Redis here)."""
    buffer.clear()
    usage.clear()
    with override_settings(ANALYTICS_BUFFER=True, API_USAGE_BUFFER=True):
        yield
    buffer.clear()
    usage.clear()


def _warm(server: APIClient, player: APIClient, packaged: Packaged) -> None:
    """One full OTP + session start, so the per-minute plan and bandwidth checks are cached."""
    response = start(player, mint(server, packaged.video))
    assert response.status_code == 200, response.content


def test_otp_query_budget(
    server: APIClient,
    player: APIClient,
    packaged: Packaged,
    production_buffers: None,
    django_assert_max_num_queries: Any,
) -> None:
    _warm(server, player, packaged)
    # The API key (with its organization) and the video. Usage is a buffered counter.
    with django_assert_max_num_queries(2):
        mint(server, packaged.video, userId="u1", name="Ada", whitelisthref="example.com")


def test_otp_query_budget_without_buffer(
    server: APIClient,
    player: APIClient,
    packaged: Packaged,
    django_assert_max_num_queries: Any,
) -> None:
    _warm(server, player, packaged)
    with django_assert_max_num_queries(3):  # + the usage row update
        mint(server, packaged.video)


def test_session_query_budget(
    server: APIClient,
    player: APIClient,
    packaged: Packaged,
    production_buffers: None,
    django_assert_max_num_queries: Any,
) -> None:
    with tenant_context(packaged.video.organization):
        PlayerProfile.objects.create(name="Default", is_default=True, options={})
        Subtitle.objects.create(
            video=packaged.video, language="en", label="English", source="manual"
        )
    services.replace_chapters(packaged.video, [{"start": 0, "title": "Intro"}])
    _warm(server, player, packaged)
    minted = mint(server, packaged.video, whitelisthref="example.com", userId="u2")
    # Only the video row: keys, captions, chapters, thumbnails, the profile, the account's
    # security settings, blocks, plan and bandwidth checks are cached; events are buffered.
    with django_assert_max_num_queries(1):
        response = start(player, minted, ancestorOrigins=["https://example.com"])
    assert response.status_code == 200, response.content
    body = response.json()
    assert [c["language"] for c in body["captions"]] == ["en"]
    assert body["chapters"] == [{"start": 0.0, "title": "Intro"}]


def test_session_query_budget_cold(
    server: APIClient,
    player: APIClient,
    packaged: Packaged,
    production_buffers: None,
    django_assert_max_num_queries: Any,
) -> None:
    """The first session of an organization in a minute also checks its plan and bandwidth."""
    minted = mint(server, packaged.video)
    with django_assert_max_num_queries(18):
        assert start(player, minted).status_code == 200


def _session(server: APIClient, client: APIClient, packaged: Packaged, **otp: Any) -> Any:
    response = start(client, mint(server, packaged.video, **otp))
    assert response.status_code == 200, response.content
    return response.json()


def test_cached_session_data_follows_caption_and_chapter_changes(
    server: APIClient, player: APIClient, packaged: Packaged
) -> None:
    video = packaged.video
    assert _session(server, player, packaged)["captions"] == []
    with tenant_context(video.organization):
        english = services.create_subtitle(
            video, language="en", label="English", source="manual", cues=[]
        )
        services.update_subtitle(english, {"is_default": True})
        services.create_subtitle(video, language="fr", label="Français", source="manual", cues=[])
    body = _session(server, player, packaged)
    assert [(c["language"], c["default"]) for c in body["captions"]] == [
        ("en", True),
        ("fr", False),
    ]
    with tenant_context(video.organization):
        french = Subtitle.objects.get(language="fr")
        services.update_subtitle(french, {"is_default": True})  # _make_default uses update()
    body = _session(server, player, packaged)
    assert [(c["language"], c["default"]) for c in body["captions"]] == [
        ("fr", True),
        ("en", False),
    ]
    with tenant_context(video.organization):
        Subtitle.objects.filter(language="fr").first().delete()  # type: ignore[union-attr]
    assert [c["language"] for c in _session(server, player, packaged)["captions"]] == ["en"]

    services.replace_chapters(video, [{"start": 0, "title": "One"}])  # bulk_create
    assert _session(server, player, packaged)["chapters"] == [{"start": 0.0, "title": "One"}]
    services.replace_chapters(video, [{"start": 0, "title": "Two"}, {"start": 5, "title": "Three"}])
    assert [c["title"] for c in _session(server, player, packaged)["chapters"]] == ["Two", "Three"]


def test_cached_player_profiles_follow_changes(
    server: APIClient, player: APIClient, packaged: Packaged, plan: Organization
) -> None:
    with tenant_context(plan):
        first = PlayerProfile.objects.create(
            name="A", is_default=True, options={"primaryColor": "#FF0000"}
        )
    assert _session(server, player, packaged)["theme"]["primaryColor"] == "#FF0000"
    services.save_profile(
        plan, first, name=None, options={"primaryColor": "#00FF00"}, is_default=None
    )
    assert _session(server, player, packaged)["theme"]["primaryColor"] == "#00FF00"
    with tenant_context(plan):
        second = PlayerProfile.objects.create(name="B", options={"primaryColor": "#0000FF"})
    assert _session(server, player, packaged, player=second.pk)["theme"]["primaryColor"] == (
        "#0000FF"
    )
    services.save_profile(plan, second, name=None, options=None, is_default=True)
    assert _session(server, player, packaged)["theme"]["primaryColor"] == "#0000FF"


def test_new_block_applies_to_the_next_session_at_once(
    server: APIClient, player: APIClient, packaged: Packaged, plan: Organization
) -> None:
    _session(server, player, packaged, userId="learner-9")  # caches "no blocks"
    piracy.block(plan, BlockedEntity.Type.USER_ID, "learner-9", "test")
    response = start(player, mint(server, packaged.video, userId="learner-9"))
    assert response.status_code == 403
    assert response.json()["code"] == "blocked"
