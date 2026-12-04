"""Recording to VOD with a mocked FFmpeg and S3 (moto): decrypt the top rendition, remux, create
the video in "Live recordings", start the pipeline; live:recording_ready when it is ready. Plus
segment cleanup."""

from __future__ import annotations

from datetime import timedelta
from pathlib import Path
from typing import Any
from unittest import mock

import pytest
from django.utils import timezone

from apps.accounts.models import Organization, User
from apps.developers import webhooks
from apps.developers.models import WebhookDelivery
from apps.live import encoding, services
from apps.live.models import LiveSession, LiveStream
from apps.videos import pipeline, signals, storage
from apps.videos.models import Folder, Video, VideoStatus
from apps.videos.services import VideoError
from workers import live as worker

from .conftest import go_live

pytestmark = pytest.mark.django_db
INIT = b"\x00\x00\x00\x10ftypiso6" + b"I" * 40
CLEAR = [b"\x00\x00\x00\x18styp-first-" + b"a" * 300, b"\x00\x00\x00\x18styp-second" + b"b" * 200]


class FakeRemux:
    """Stands in for ``pipeline.run``: the "MP4" is the decrypted parts joined."""

    def __init__(self) -> None:
        self.commands: list[list[str]] = []

    def __call__(self, cmd: list[str], **kwargs: Any) -> str:
        self.commands.append(cmd)
        if "concat" in cmd:
            listing = Path(cmd[cmd.index("-i") + 1]).read_text().splitlines()
            parts = [Path(line[len("file '") : -1]) for line in listing]
        else:
            parts = [Path(cmd[cmd.index("-i") + 1])]
        Path(cmd[-1]).write_bytes(b"".join(p.read_bytes() for p in parts))
        return ""


def recording_of(session: LiveSession) -> Video:
    video_id = LiveSession.unscoped.get(pk=session.pk).video_id
    assert video_id is not None
    return Video.unscoped.get(pk=video_id)


@pytest.fixture
def remux(monkeypatch: pytest.MonkeyPatch) -> FakeRemux:
    fake = FakeRemux()
    monkeypatch.setattr(pipeline, "run", fake)
    return fake


@pytest.fixture
def started() -> Any:
    with mock.patch("apps.videos.services.mark_uploaded") as mocked:
        yield mocked


def broadcast_with_media(stream: LiveStream, *, runs: int = 1, marker: bool = True) -> LiveSession:
    """A finished broadcast whose encrypted segments are in the media bucket."""
    for _ in range(runs):
        session, job = go_live(stream, "conn-1")
    key, iv = bytes.fromhex(job["key"]["key"]), job["key"]["iv"]
    bucket = storage.media_bucket()
    top = f"{session.prefix}hls/{job['renditions'][0]['name']}/"
    for run in range(1, runs + 1):
        first = encoding.start_number(run)
        storage.upload_bytes(INIT, bucket, f"{top}init_{run}.mp4", "video/mp4")
        for n, clear in enumerate(CLEAR):
            data = encoding.encrypt_segment(clear, key, iv)
            storage.upload_bytes(data, bucket, f"{top}seg_{first + n:08d}.m4s", "video/iso.segment")
    storage.upload_bytes(b"#EXTM3U\n", bucket, f"{top}index.m3u8", "application/vnd.apple.mpegurl")
    if marker:
        storage.upload_bytes(
            b"done\n", bucket, session.prefix + encoding.done_marker(runs), "text/plain"
        )
    with mock.patch("workers.live.record_session.apply_async"):
        services.end_session(session, "disconnected")
    session.refresh_from_db()
    return session


def test_recording_becomes_a_video(
    s3: Any, stream: LiveStream, remux: FakeRemux, started: Any
) -> None:
    session = broadcast_with_media(stream)
    assert session.recording_status == LiveSession.Recording.PENDING
    assert worker.record_session(session.pk) == "created"
    session.refresh_from_db()
    video = recording_of(session)
    assert session.recording_status == LiveSession.Recording.PROCESSING
    assert video.folder is not None
    assert video.folder.name == "Live recordings"
    assert video.title.startswith("Weekly class (")
    assert video.title.endswith("UTC)")
    assert video.params == {"liveStreamId": stream.public_id, "liveSessionId": str(session.pk)}
    stored = storage.read_bytes(storage.source_bucket(), video.source_key, max_bytes=10**6)
    assert stored == INIT + b"".join(CLEAR)  # decrypted, in order; no clear copy kept in media
    started.assert_called_once()
    assert started.call_args.kwargs["size"] == len(stored)
    assert "-c" in remux.commands[0]
    assert "copy" in remux.commands[0]
    assert worker.record_session(session.pk) == "done"  # idempotent
    assert Video.unscoped.count() == 1


def test_restarted_transcoder_runs_are_joined(
    s3: Any, stream: LiveStream, remux: FakeRemux, started: Any
) -> None:
    session = broadcast_with_media(stream, runs=2)
    assert session.transcoder_runs == 2
    assert worker.record_session(session.pk) == "created"
    assert "concat" in remux.commands[0]
    video = recording_of(session)
    stored = storage.read_bytes(storage.source_bucket(), video.source_key, max_bytes=10**6)
    assert stored == (INIT + b"".join(CLEAR)) * 2


def test_waits_for_the_transcoders_last_upload(
    s3: Any, stream: LiveStream, remux: FakeRemux, started: Any
) -> None:
    session = broadcast_with_media(stream, marker=False)
    with mock.patch("workers.live.record_session.apply_async") as again:
        assert worker.record_session(session.pk) == "waiting"
    again.assert_called_once_with(args=(session.pk,), countdown=worker.RECORDING_RETRY_SECONDS)
    LiveSession.unscoped.filter(pk=session.pk).update(
        ended_at=timezone.now() - timedelta(minutes=10)
    )
    assert worker.record_session(session.pk) == "created"  # gave up waiting: use what is there


def test_a_broadcast_without_media_fails_cleanly(s3: Any, stream: LiveStream) -> None:
    session, _ = go_live(stream)
    with mock.patch("workers.live.record_session.apply_async"):
        services.end_session(session, "disconnected")
    LiveSession.unscoped.filter(pk=session.pk).update(
        ended_at=timezone.now() - timedelta(minutes=10)
    )
    assert worker.record_session(session.pk) == "failed"
    session.refresh_from_db()
    assert session.recording_status == LiveSession.Recording.FAILED
    assert "never produced media" in session.recording_error
    assert not Video.unscoped.exists()


def test_storage_limits_still_apply(
    s3: Any, stream: LiveStream, remux: FakeRemux, started: Any
) -> None:
    session = broadcast_with_media(stream)
    full = VideoError("storage_limit", "No room.", status=402)
    with mock.patch("apps.videos.services.check_can_add", side_effect=full):
        assert worker.record_session(session.pk) == "failed"
    session.refresh_from_db()
    assert session.recording_status == LiveSession.Recording.FAILED
    assert session.recording_error.startswith("storage_limit")


def test_a_live_only_account_keeps_its_recordings(
    s3: Any, live_plan: Organization, owner: User, remux: FakeRemux, started: Any
) -> None:
    stream, _ = services.create_stream(live_plan, owner, {"title": "Live only stream"})
    session = broadcast_with_media(stream)
    assert worker.record_session(session.pk) == "created"
    assert Folder.unscoped.filter(organization=live_plan, name="Live recordings").count() == 1


def test_recording_off_means_no_recording(s3: Any, stream: LiveStream) -> None:
    services.update_stream(stream, {"record": False})
    session, _ = go_live(stream)
    with mock.patch("workers.live.record_session.apply_async") as queued:
        services.end_session(session, "stopped")
    queued.assert_not_called()
    assert worker.record_session(session.pk) == "skipped"


def test_ready_video_marks_the_recording_and_fires_the_webhook(
    s3: Any,
    plan: Organization,
    stream: LiveStream,
    remux: FakeRemux,
    started: Any,
    monkeypatch: pytest.MonkeyPatch,
    django_capture_on_commit_callbacks: Any,
) -> None:
    monkeypatch.setattr("apps.developers.webhooks._resolve", lambda host, port: ["93.184.215.14"])
    monkeypatch.setattr("workers.webhooks.deliver.delay", lambda pk: None)
    webhooks.create_webhook(
        plan, url="https://hooks.example.com/rec", events=["live:recording_ready"]
    )
    session = broadcast_with_media(stream)
    worker.record_session(session.pk)
    video = recording_of(session)
    Video.unscoped.filter(pk=video.pk).update(status=VideoStatus.READY)
    with django_capture_on_commit_callbacks(execute=True):
        signals.video_ready.send(sender=Video, video=video)
    session.refresh_from_db()
    assert session.recording_status == LiveSession.Recording.READY
    delivery = WebhookDelivery.unscoped.get(event="live:recording_ready")
    payload = delivery.payload["payload"]
    assert payload["id"] == stream.public_id
    assert payload["sessionId"] == session.pk
    assert payload["video"]["id"] == video.public_id
    assert payload["recordings"][0]["recording"] == {
        "enabled": True,
        "status": "ready",
        "videoId": video.public_id,
    }


def test_failed_video_marks_the_recording_failed(
    s3: Any, stream: LiveStream, remux: FakeRemux, started: Any
) -> None:
    session = broadcast_with_media(stream)
    worker.record_session(session.pk)
    video = recording_of(session)
    video.error_message = "Unsupported codec"
    signals.video_failed.send(sender=Video, video=video)
    session.refresh_from_db()
    assert session.recording_status == LiveSession.Recording.FAILED
    assert session.recording_error == "Unsupported codec"


# ----------------------------------------------------------------------------- cleanup


def test_cleanup_deletes_old_segments_only(
    s3: Any, stream: LiveStream, remux: FakeRemux, started: Any, settings: Any
) -> None:
    settings.LIVE_SEGMENT_RETENTION_HOURS = 24
    old = broadcast_with_media(stream)
    worker.record_session(old.pk)
    LiveSession.unscoped.filter(pk=old.pk).update(ended_at=timezone.now() - timedelta(hours=30))
    fresh, _ = go_live(stream, "conn-2")
    storage.upload_bytes(b"x", storage.media_bucket(), fresh.prefix + "hls/a.m4s", "video/mp4")
    with mock.patch("workers.live.record_session.apply_async"):
        services.end_session(fresh, "disconnected")
    waiting, _ = go_live(stream, "conn-3")
    with mock.patch("workers.live.record_session.apply_async"):
        services.end_session(waiting, "disconnected")
    LiveSession.unscoped.filter(pk=waiting.pk).update(ended_at=timezone.now() - timedelta(hours=30))

    assert worker.cleanup_sessions() == 1
    assert list(storage.iter_objects(storage.media_bucket(), old.prefix)) == []
    assert list(storage.iter_objects(storage.media_bucket(), fresh.prefix))
    assert LiveSession.unscoped.get(pk=old.pk).segments_deleted_at is not None
    assert LiveSession.unscoped.get(pk=waiting.pk).segments_deleted_at is None  # recording waits


def test_delete_live_prefix_only_takes_live_prefixes(
    s3: Any, stream: LiveStream, django_capture_on_commit_callbacks: Any
) -> None:
    bucket = storage.media_bucket()
    storage.upload_bytes(b"x", bucket, f"live/{stream.pk}/1/hls/a.m4s", "video/mp4")
    storage.upload_bytes(b"x", bucket, "videos/1/hls/a.m4s", "video/mp4")
    with pytest.raises(ValueError, match="Not a live prefix"):
        worker.delete_live_prefix("videos/1/")
    with pytest.raises(ValueError, match="Not a live prefix"):
        worker.delete_live_prefix("live/")
    with django_capture_on_commit_callbacks(execute=True):
        services.delete_stream(stream, None)
    assert list(storage.iter_objects(bucket, "live/")) == []
    assert list(storage.iter_objects(bucket, "videos/"))
