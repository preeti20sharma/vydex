"""Browser-direct multipart uploads, plan limits, and the pipeline that follows."""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

import pytest
import requests
from rest_framework.test import APIClient

from apps.accounts.models import Organization, User
from apps.core.roles import Role
from apps.core.tenancy import tenant_context
from apps.license.keys import unwrap
from apps.license.models import ContentKey
from apps.videos import storage
from apps.videos.models import FileKind, Rendition, Video, VideoStatus
from apps.videos.pipeline import SourceError, ToolError

from .conftest import FakeTools, keys

pytestmark = pytest.mark.django_db
API = "/api/app/"
MB = 1024 * 1024


def start(
    client: APIClient, filename: str = "Intro lesson.mp4", size: int = 1000, **extra: Any
) -> Any:
    body = {"filename": filename, "size": size, "content_type": "video/mp4", **extra}
    return client.post(f"{API}uploads/", body, format="json")


def put_parts(client: APIClient, video_id: str, chunks: list[bytes]) -> list[dict[str, Any]]:
    numbers = list(range(1, len(chunks) + 1))
    signed = client.post(
        f"{API}uploads/{video_id}/parts/", {"part_numbers": numbers}, format="json"
    ).json()
    parts = []
    for item, chunk in zip(signed, chunks, strict=True):
        response = requests.put(item["url"], data=chunk, timeout=10)
        assert response.status_code == 200
        parts.append({"part_number": item["part_number"], "etag": response.headers["ETag"]})
    return parts


def upload(client: APIClient, data: bytes = b"v" * 1000, filename: str = "Intro lesson.mp4") -> Any:
    created = start(client, filename, len(data))
    assert created.status_code == 201, created.json()
    video_id = created.json()["video"]["id"]
    parts = put_parts(client, video_id, [data])
    return client.post(f"{API}uploads/{video_id}/complete/", {"parts": parts}, format="json")


def test_upload_creates_video_and_multipart_upload(
    owner_client: APIClient, plan: Organization, s3: Any
) -> None:
    response = start(owner_client, "my_first-video.MOV", 3 * 1024**3, folder=None)
    assert response.status_code == 201
    body = response.json()
    assert body["video"]["title"] == "my first video"
    assert body["video"]["status"] == "uploading"
    assert body["upload"]["part_size"] == 8 * MB
    assert body["upload"]["key"].endswith("/source.mov")
    assert body["upload"]["upload_id"]


def test_multipart_upload_resume_and_complete_starts_processing(
    owner_client: APIClient,
    plan: Organization,
    s3: Any,
    django_capture_on_commit_callbacks: Callable[..., Any],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    queued: list[tuple[int, int]] = []
    monkeypatch.setattr("workers.media.probe.delay", lambda *a: queued.append(a))
    data = [b"a" * (5 * MB), b"b" * 1234]
    video_id = start(owner_client, size=sum(len(d) for d in data)).json()["video"]["id"]

    first = put_parts(owner_client, video_id, data[:1])
    # A reload: the browser asks which parts are already stored.
    stored = owner_client.get(f"{API}uploads/{video_id}/parts/").json()
    assert [(p["part_number"], p["size"]) for p in stored] == [(1, 5 * MB)]
    signed = owner_client.post(
        f"{API}uploads/{video_id}/parts/", {"part_numbers": [2]}, format="json"
    ).json()
    etag = requests.put(signed[0]["url"], data=data[1], timeout=10).headers["ETag"]
    with django_capture_on_commit_callbacks(execute=True):
        done = owner_client.post(
            f"{API}uploads/{video_id}/complete/",
            {"parts": [*first, {"part_number": 2, "etag": etag}]},
            format="json",
        )
    assert done.status_code == 200
    assert done.json()["status"] == "queued"
    video = Video.unscoped.get(public_id=video_id)
    assert video.source_size == 5 * MB + 1234
    assert video.upload_id == ""
    assert video.uploaded_at
    assert queued == [(video.pk, 1)]
    assert video.files.get().kind == FileKind.SOURCE
    # Finished uploads cannot be signed again.
    again = owner_client.post(
        f"{API}uploads/{video_id}/parts/", {"part_numbers": [3]}, format="json"
    )
    assert again.status_code == 409


def test_abort_discards_the_video(owner_client: APIClient, plan: Organization, s3: Any) -> None:
    video_id = start(owner_client).json()["video"]["id"]
    assert owner_client.delete(f"{API}uploads/{video_id}/").status_code == 204
    assert not Video.unscoped.filter(public_id=video_id).exists()


@pytest.mark.parametrize(
    ("filename", "size", "code"),
    [("notes.pdf", 10, "unsupported_type"), ("a.mp4", 200 * 1024**3, "too_large")],
)
def test_upload_validation(
    owner_client: APIClient, plan: Organization, s3: Any, filename: str, size: int, code: str
) -> None:
    response = start(owner_client, filename, size)
    assert response.status_code == 400
    assert response.json()["code"] == code


def test_plan_limits(owner_client: APIClient, plan: Organization, s3: Any) -> None:
    assert start(owner_client, size=11 * 1024**3).json()["code"] == "storage_limit"
    for _ in range(4):
        assert start(owner_client).status_code == 201
    response = start(owner_client)
    assert response.status_code == 402
    assert response.json()["code"] == "video_limit"


def test_no_plan_no_upload(owner_client: APIClient, org: Organization, s3: Any) -> None:
    response = start(owner_client)
    assert response.status_code == 402
    assert response.json()["code"] == "plan_inactive"


def test_only_uploaders_can_upload(
    plan: Organization, s3: Any, make_member: Callable[..., User]
) -> None:
    client = APIClient()
    client.force_login(make_member(plan, Role.ANALYST))
    assert start(client).status_code == 403
    assert client.get(f"{API}videos/").status_code == 200


def test_full_pipeline_with_fake_tools(
    owner_client: APIClient,
    plan: Organization,
    s3: Any,
    fake_tools: FakeTools,
    django_capture_on_commit_callbacks: Callable[..., Any],
) -> None:
    with django_capture_on_commit_callbacks(execute=True):
        video_id = upload(owner_client).json()["id"]

    video = Video.unscoped.get(public_id=video_id)
    assert video.status == VideoStatus.READY, (video.error_code, video.error_message)
    assert video.progress == 100
    assert (video.width, video.height, video.duration, video.has_audio) == (1920, 1080, 20.0, True)

    media = keys(s3, "test-media")
    base = storage.video_prefix(video)
    assert f"{base}hls/master.m3u8" in media
    assert f"{base}hls/1080p/index.m3u8" in media
    assert f"{base}dash/manifest.mpd" in media
    assert f"{base}dash/audio/init.mp4" in media
    assert f"{base}posters/poster_1280.jpg" in media
    assert f"{base}sprites/sprites.vtt" in media
    assert not [k for k in media if k.startswith("work/")], "intermediate files are cleaned up"
    assert not [k for k in media if k.endswith(".key")], "keys never land in the bucket"

    renditions = Rendition.unscoped.filter(video=video)
    assert renditions.filter(package="hls").count() == 5
    assert renditions.filter(package="dash", kind="audio").count() == 1
    content_keys = ContentKey.unscoped.filter(video=video)
    assert sorted(k.package for k in content_keys) == ["dash", "hls"]
    hls_key = content_keys.get(package="hls")
    assert len(unwrap(hls_key.encrypted_key, hls_key.wrapping)) == 16
    assert hls_key.iv
    assert hls_key.kid not in hls_key.encrypted_key

    assert video.poster is not None
    assert video.poster.width == 1280
    assert video.storage_bytes == video.source_size + storage.prefix_size("test-media", base)

    # Two-pass encodes for each of the 5 rungs, AES-128 key info for HLS.
    encodes = [c for c in fake_tools.commands if "-pass" in c]
    assert len(encodes) == 10
    hls = [c for c in fake_tools.commands if "-hls_key_info_file" in c]
    assert len(hls) == 5

    detail = owner_client.get(f"{API}videos/{video_id}/").json()
    assert detail["thumbnail_url"]
    assert "poster_640.jpg" in detail["thumbnail_url"]
    files = owner_client.get(f"{API}videos/{video_id}/files/").json()
    assert [p["package"] for p in files["packages"]] == ["hls", "dash"]
    assert files["original"]["kind"] == "source"
    assert files["download_enabled"] is False
    assert files["total_bytes"] == video.storage_bytes


def test_pipeline_failure_marks_video_failed_and_retry_recovers(
    owner_client: APIClient,
    plan: Organization,
    s3: Any,
    fake_tools: FakeTools,
    django_capture_on_commit_callbacks: Callable[..., Any],
) -> None:
    fake_tools.fail_on = "packager"
    # Eager Celery re-raises the task error here; a real worker only records it.
    with pytest.raises(ToolError), django_capture_on_commit_callbacks(execute=True):
        upload(owner_client)
    video = Video.unscoped.get()
    video_id = video.public_id
    assert video.status == VideoStatus.FAILED
    assert video.error_code == "processing_failed"
    assert "Try again" in video.error_message

    fake_tools.fail_on = None
    with django_capture_on_commit_callbacks(execute=True):
        assert owner_client.post(f"{API}videos/{video_id}/retry/").status_code == 200
    video.refresh_from_db()
    assert video.status == VideoStatus.READY


def test_unreadable_source_fails_with_a_customer_message(
    owner_client: APIClient,
    plan: Organization,
    s3: Any,
    fake_tools: FakeTools,
    django_capture_on_commit_callbacks: Callable[..., Any],
) -> None:
    fake_tools.probe = {"streams": [{"codec_type": "audio"}], "format": {"duration": "4"}}
    with pytest.raises(SourceError), django_capture_on_commit_callbacks(execute=True):
        upload(owner_client)
    video = Video.unscoped.get()
    assert video.status == VideoStatus.FAILED
    assert video.error_code == "unsupported_source"
    assert video.error_message.startswith("No video stream found")


def test_stale_tasks_do_nothing(plan: Organization, s3: Any, fake_tools: FakeTools) -> None:
    from workers.media import probe

    with tenant_context(plan):
        video = Video.objects.create(title="Gone", status=VideoStatus.QUEUED)
    Video.unscoped.filter(pk=video.pk).update(version=2)
    probe(video.pk, 1)
    assert fake_tools.commands == []


def test_usage_on_me(owner_client: APIClient, plan: Organization, s3: Any) -> None:
    start(owner_client, size=5000)
    usage = owner_client.get(f"{API}me/").json()["active"]["usage"]
    assert (usage["storage_bytes"], usage["videos"], usage["bandwidth_bytes"]) == (5000, 1, 0)
