"""seed_demo's live data: a live plan and the four sample streams, created once."""

from __future__ import annotations

import pytest
from django.core.management import call_command
from django.test import override_settings

from apps.accounts.models import Organization
from apps.billing.models import Subscription
from apps.live import gating
from apps.live.models import ChatMessage, LiveSession, LiveStatus, LiveStream, Poll

pytestmark = pytest.mark.django_db


@override_settings(DEBUG=True)
def test_seed_demo_adds_sample_streams_once(capsys: pytest.CaptureFixture[str]) -> None:
    call_command("seed_demo")
    first = capsys.readouterr().out
    call_command("seed_demo")
    second = capsys.readouterr().out
    org = Organization.objects.get(slug="demo-academy")
    assert "Stream key for" in first
    assert "Stream key for" not in second  # shown once
    assert Subscription.unscoped.filter(organization=org, kind="live").count() == 1
    assert gating.access(org).plan_id == "live-growth"
    streams = {s.title: s for s in LiveStream.unscoped.filter(organization=org)}
    assert len(streams) == 4
    sample = streams["Office hours (sample)"]
    assert sample.is_sample
    assert sample.status == LiveStatus.LIVE
    session = LiveSession.unscoped.get(stream=sample)
    assert session.status == LiveSession.Status.ACTIVE
    assert len(session.health) == 90
    assert ChatMessage.unscoped.filter(stream=sample).count() == 5
    assert Poll.unscoped.filter(stream=sample).count() == 2
    assert streams["Spring launch Q&A"].status == LiveStatus.SCHEDULED
    past = LiveSession.unscoped.get(stream=streams["Webinar: protecting course videos"])
    assert past.recording_status == LiveSession.Recording.READY
    assert past.video is not None
    assert past.video.folder is not None
    assert past.video.folder.name == "Live recordings"
