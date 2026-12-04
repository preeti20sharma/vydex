"""Public REST API v1: key levels, tenancy (another organization's key gets 404), and behaviour."""

from __future__ import annotations

import io
from collections.abc import Callable
from typing import Any

import pytest
import requests
from django.test import override_settings
from django.utils import timezone
from PIL import Image
from rest_framework.test import APIClient

from apps.accounts.models import Organization
from apps.core.models import AuditLog
from apps.developers.models import Webhook
from apps.playback.models import Policy
from apps.videos.models import Chapter, FileKind, Folder, MediaFile, Subtitle, Tag, Video
from apps.videos.models import VideoStatus as S

pytestmark = pytest.mark.django_db
V1 = "/v1"


def make_video(org: Organization, title: str = "Lesson", **fields: Any) -> Video:
    fields.setdefault("status", S.READY)
    fields.setdefault("duration", 120.0)
    return Video.unscoped.create(organization=org, title=title, **fields)


def jpeg(width: int = 640, height: int = 360) -> io.BytesIO:
    buffer = io.BytesIO()
    Image.new("RGB", (width, height), (10, 120, 90)).save(buffer, "JPEG")
    buffer.seek(0)
    buffer.name = "poster.jpg"
    return buffer


SRT = b"1\n00:00:01,000 --> 00:00:03,000\nHello there\n\n2\n00:00:04,000 --> 00:00:06,000\nBye\n"


# ----------------------------------------------------------------------------- auth and levels


def test_requests_need_a_valid_key(plan: Organization) -> None:
    assert APIClient().get(f"{V1}/videos").status_code == 401
    bad = APIClient(HTTP_AUTHORIZATION="Apisecret vsk_nothere_secret")
    response = bad.get(f"{V1}/videos")
    assert response.status_code == 401
    assert response.json()["code"] == "authentication_failed"
    session = APIClient()
    assert session.get(f"{V1}/videos", HTTP_AUTHORIZATION="Bearer x").status_code == 401


@pytest.mark.parametrize(
    ("level", "method", "path", "allowed"),
    [
        ("viewer", "get", "/videos", True),
        ("viewer", "put", "/videos", False),
        ("otpCreator", "put", "/videos", False),
        ("uploader", "put", "/videos/importUrl", True),
        ("uploader", "delete", "/videos?ids=abc", False),
        ("uploader", "post", "/folders", False),
        ("editor", "post", "/folders", True),
        ("viewer", "get", "/policy", True),
        ("uploader", "post", "/policy", False),
        ("viewer", "get", "/hooks", True),
        ("uploader", "post", "/hooks", False),
        ("viewer", "post", "/videos/tags", False),
    ],
)
def test_key_levels(
    keys: Callable[[str], APIClient],
    plan: Organization,
    level: str,
    method: str,
    path: str,
    allowed: bool,
) -> None:
    response = getattr(keys(level), method)(f"{V1}{path}", {}, format="json")
    if allowed:
        assert response.status_code != 403, response.content
    else:
        assert response.status_code == 403
        assert response.json()["code"] == "permission_denied"


def test_every_video_endpoint_hides_other_organizations(
    plan: Organization, rival: APIClient, s3: Any
) -> None:
    video = make_video(plan)
    folder = Folder.unscoped.create(organization=plan, name="Private")
    poster = MediaFile.unscoped.create(
        organization=plan, video=video, version=1, kind=FileKind.POSTER, bucket="b", key="k_1.jpg"
    )
    subtitle = Subtitle.unscoped.create(
        organization=plan, video=video, language="en", label="English", source="manual"
    )
    vid = video.public_id
    not_found = [
        rival.get(f"{V1}/videos/{vid}"),
        rival.post(f"{V1}/videos/{vid}", {"title": "Mine"}, format="json"),
        rival.put(f"{V1}/videos/{vid}", {"title": "Mine"}, format="json"),
        rival.delete(f"{V1}/videos?ids={vid}"),
        rival.post(f"{V1}/videos/{vid}/uploaded", {}, format="json"),
        rival.get(f"{V1}/videos/{vid}/chapters"),
        rival.put(f"{V1}/videos/{vid}/chapters", {"chapters": []}, format="json"),
        rival.get(f"{V1}/videos/{vid}/files"),
        rival.post(f"{V1}/videos/{vid}/files", {"kind": "poster", "time": 1}, format="json"),
        rival.get(f"{V1}/videos/{vid}/files/poster_{poster.pk}"),
        rival.delete(f"{V1}/videos/{vid}/files/subtitle_{subtitle.pk}"),
        rival.get(f"{V1}/videos/{vid}/params"),
        rival.post(f"{V1}/videos/{vid}/params", {"params": {"a": "b"}}, format="json"),
        rival.post(f"{V1}/videos/tags", {"videos": [vid], "tags": ["x"]}, format="json"),
        rival.put(f"{V1}/videos/tags", {"videos": [vid], "tags": []}, format="json"),
        rival.get(f"{V1}/folders/{folder.pk}"),
        rival.put(f"{V1}/folders/{folder.pk}", {"name": "Mine"}, format="json"),
        rival.delete(f"{V1}/folders/{folder.pk}"),
        rival.post(f"{V1}/folders", {"name": "Sub", "parentId": folder.pk}, format="json"),
        rival.put(
            f"{V1}/videos",
            {"filename": "a.mp4", "size": 10, "folderId": folder.pk},
            format="json",
        ),
        rival.put(
            f"{V1}/videos/importUrl",
            {"url": "https://example.com/a.mp4", "folderId": folder.pk},
            format="json",
        ),
    ]
    for response in not_found:
        assert response.status_code == 404, (response.request["PATH_INFO"], response.content)
    # Lists never show another organization's rows.
    assert rival.get(f"{V1}/videos").json()["count"] == 0
    assert rival.get(f"{V1}/videos?q={vid}").json()["rows"] == []
    assert rival.get(f"{V1}/folders").json() == []
    assert rival.get(f"{V1}/videos/tags").json() == []
    video.refresh_from_db()
    assert video.title == "Lesson"
    assert video.deleted_at is None
    assert Folder.unscoped.filter(pk=folder.pk).exists()
    assert Subtitle.unscoped.filter(pk=subtitle.pk).exists()


# ----------------------------------------------------------------------------- uploads


def test_upload_policy_then_complete(
    plan: Organization,
    uploader: APIClient,
    s3: Any,
    django_capture_on_commit_callbacks: Callable[..., Any],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    probes: list[Any] = []
    monkeypatch.setattr("workers.media.probe.delay", lambda *a: probes.append(a))
    folder = Folder.unscoped.create(organization=plan, name="Course")
    data = b"v" * 2000
    response = uploader.put(
        f"{V1}/videos",
        {"title": "Intro", "folderId": folder.pk, "filename": "intro.mp4", "size": len(data)},
        format="json",
    )
    assert response.status_code == 201, response.content
    body = response.json()
    assert body["video"]["status"] == "uploading"
    assert body["video"]["folderPath"] == [{"id": folder.pk, "name": "Course"}]
    upload = body["upload"]
    assert upload["partCount"] == 1 == len(upload["parts"])
    assert upload["partSize"] >= 8 * 1024 * 1024
    assert upload["completeUrl"].endswith(f"/v1/videos/{body['video']['id']}/uploaded")
    put = requests.put(upload["parts"][0]["url"], data=data, timeout=10)
    assert put.status_code == 200

    with django_capture_on_commit_callbacks(execute=True):
        done = uploader.post(upload["completeUrl"], {}, format="json")  # parts listed by the server
    assert done.status_code == 200, done.content
    assert done.json()["status"] == "queued"
    assert done.json()["originalSizeMb"] == 0.0
    assert probes, "processing was queued"
    again = uploader.post(upload["completeUrl"], {}, format="json")
    assert again.status_code == 409
    assert again.json()["code"] == "not_uploading"


def test_upload_signs_at_most_1000_parts(
    plan: Organization, uploader: APIClient, s3: Any, settings: Any
) -> None:
    settings.MAX_UPLOAD_BYTES = 200 * 1024**3
    response = uploader.put(
        f"{V1}/videos", {"filename": "big.mov", "size": 9 * 1024**3}, format="json"
    )
    assert response.status_code == 201, response.content
    upload = response.json()["upload"]
    assert upload["partCount"] <= 1000
    assert upload["partCount"] * upload["partSize"] >= 9 * 1024**3


def test_upload_refusals(plan: Organization, uploader: APIClient, s3: Any) -> None:
    response = uploader.put(f"{V1}/videos", {"filename": "notes.pdf", "size": 10}, format="json")
    assert response.json()["code"] == "unsupported_type"
    response = uploader.put(f"{V1}/videos", {"filename": "a.mp4"}, format="json")
    assert response.status_code == 400
    assert response.json()["code"] == "invalid"
    assert "size" in response.json()["details"]


@override_settings(IMPORT_ALLOW_PRIVATE_NETWORKS=True)
def test_import_url(plan: Organization, uploader: APIClient) -> None:
    response = uploader.put(
        f"{V1}/videos/importUrl", {"url": "https://cdn.example.com/clip.mp4"}, format="json"
    )
    assert response.status_code == 201, response.content
    assert response.json()["title"] == "clip"
    bad = uploader.put(f"{V1}/videos/importUrl", {"url": "ftp://example.com/a.mp4"}, format="json")
    assert bad.status_code == 400


# ----------------------------------------------------------------------------- videos


def test_list_filters_and_pages(plan: Organization, viewer: APIClient) -> None:
    folder = Folder.unscoped.create(organization=plan, name="F")
    tag = Tag.unscoped.create(organization=plan, name="Course")
    a = make_video(plan, "Alpha", folder=folder)
    a.tags.add(tag)
    make_video(plan, "Beta", status=S.FAILED, error_code="processing_failed")
    make_video(plan, "Gamma", deleted_at=timezone.now())

    body = viewer.get(f"{V1}/videos").json()
    assert body["count"] == 2
    assert body["page"] == 1
    assert body["limit"] == 20
    assert [r["title"] for r in body["rows"]] == ["Beta", "Alpha"]
    assert body["rows"][0]["error"]["code"] == "processing_failed"
    assert body["rows"][1]["error"] is None
    assert viewer.get(f"{V1}/videos?q=alp").json()["rows"][0]["id"] == a.public_id
    assert viewer.get(f"{V1}/videos?q={a.public_id}").json()["count"] == 1
    assert viewer.get(f"{V1}/videos?folderId={folder.pk}").json()["count"] == 1
    assert viewer.get(f"{V1}/videos?folderId=root").json()["rows"][0]["title"] == "Beta"
    assert viewer.get(f"{V1}/videos?tag=course").json()["count"] == 1
    assert viewer.get(f"{V1}/videos?status=failed,queued").json()["count"] == 1
    page = viewer.get(f"{V1}/videos?limit=1&page=2").json()
    assert page["count"] == 2
    assert [r["title"] for r in page["rows"]] == ["Alpha"]
    video = viewer.get(f"{V1}/videos/{a.public_id}").json()
    assert set(video) >= {"id", "title", "upload_time", "tags", "length", "status", "totalSizeMb",
                          "originalSizeMb", "posters", "folderPath"}  # fmt: skip
    assert video["tags"] == ["Course"]


def test_update_and_replace(plan: Organization, editor: APIClient) -> None:
    folder = Folder.unscoped.create(organization=plan, name="F")
    video = make_video(plan, "Old", description="Keep me")
    url = f"{V1}/videos/{video.public_id}"
    response = editor.post(
        url, {"title": "New", "tags": ["a", "b"], "folderId": folder.pk}, format="json"
    )
    assert response.status_code == 200, response.content
    body = response.json()
    assert (body["title"], body["description"], body["tags"], body["folderId"]) == (
        "New", "Keep me", ["a", "b"], folder.pk,
    )  # fmt: skip
    replaced = editor.put(url, {"title": "Replaced"}, format="json").json()
    assert (replaced["description"], replaced["tags"], replaced["folderId"]) == ("", [], None)
    assert editor.put(url, {}, format="json").status_code == 400
    assert (
        editor.post(url, {"folderId": 999999}, format="json").json()["code"] == "folder_not_found"
    )


def test_delete_moves_to_trash_all_or_nothing(plan: Organization, editor: APIClient) -> None:
    a, b = make_video(plan, "A"), make_video(plan, "B")
    missing = editor.delete(f"{V1}/videos?ids={a.public_id},{'0' * 32}")
    assert missing.status_code == 404
    assert Video.unscoped.filter(deleted_at=None).count() == 2
    response = editor.delete(f"{V1}/videos?ids={a.public_id},{b.public_id}")
    assert response.json() == {"count": 2}
    assert Video.unscoped.filter(deleted_at=None).count() == 0
    assert editor.get(f"{V1}/videos/{a.public_id}").status_code == 404
    assert AuditLog.unscoped.filter(action="video.trashed").count() == 2
    assert editor.delete(f"{V1}/videos").json()["code"] == "invalid_ids"


def test_chapters(plan: Organization, editor: APIClient, viewer: APIClient) -> None:
    video = make_video(plan)
    url = f"{V1}/videos/{video.public_id}/chapters"
    chapters = [{"start": 30, "title": "Two"}, {"start": 0, "title": "One"}]
    response = editor.put(url, {"chapters": chapters}, format="json")
    assert response.status_code == 200, response.content
    assert [c["title"] for c in viewer.get(url).json()["chapters"]] == ["One", "Two"]
    bad = editor.put(url, {"chapters": [{"start": 500, "title": "Late"}]}, format="json")
    assert bad.json()["code"] == "invalid_chapter"
    assert Chapter.unscoped.count() == 2


def test_params(plan: Organization, editor: APIClient, viewer: APIClient) -> None:
    video = make_video(plan)
    url = f"{V1}/videos/{video.public_id}/params"
    assert viewer.get(url).json() == {"params": {}}
    assert editor.post(url, {"params": {"courseId": "c-1", "n": 5}}, format="json").json() == {
        "params": {"courseId": "c-1", "n": "5"}
    }
    assert editor.post(url, {"params": {"n": None}}, format="json").json() == {
        "params": {"courseId": "c-1"}
    }
    assert editor.post(url, {"params": {"bad key": "x"}}, format="json").status_code == 400
    assert editor.post(url, {"params": {"k": "x" * 2000}}, format="json").status_code == 400
    many = {f"k{i}": "v" for i in range(51)}
    assert editor.post(url, {"params": many}, format="json").status_code == 400
    assert editor.post(url, {"params": "nope"}, format="json").status_code == 400
    assert viewer.post(url, {"params": {}}, format="json").status_code == 403


def test_tags(plan: Organization, editor: APIClient) -> None:
    a, b = make_video(plan, "A"), make_video(plan, "B")
    ids = [a.public_id, b.public_id]
    added = editor.post(f"{V1}/videos/tags", {"videos": ids, "tags": ["x", "y"]}, format="json")
    assert added.json() == {"count": 2}
    editor.put(f"{V1}/videos/tags", {"videos": [a.public_id], "tags": ["z"]}, format="json")
    counts = {t["name"]: t["videoCount"] for t in editor.get(f"{V1}/videos/tags").json()}
    assert counts == {"x": 1, "y": 1, "z": 1}
    empty = editor.post(f"{V1}/videos/tags", {"videos": ids, "tags": []}, format="json")
    assert empty.json()["code"] == "invalid_tags"


# ----------------------------------------------------------------------------- files


def test_posters_and_subtitles(plan: Organization, editor: APIClient, s3: Any) -> None:
    video = make_video(plan)
    url = f"{V1}/videos/{video.public_id}/files"
    poster = editor.post(url, {"kind": "poster", "file": jpeg()}, format="multipart")
    assert poster.status_code == 201, poster.content
    assert poster.json()["kind"] == "poster"
    assert poster.json()["current"] is True
    caption = editor.post(
        url,
        {"kind": "subtitle", "language": "en", "label": "English", "file": io.BytesIO(SRT)},
        format="multipart",
    )
    assert caption.status_code == 201, caption.content
    listed = editor.get(url).json()
    kinds = [f["kind"] for f in listed]
    assert kinds.count("poster") == 2
    assert kinds.count("subtitle") == 1  # 640 and 320 wide
    detail = editor.get(f"{url}/{caption.json()['id']}").json()
    assert [c["text"] for c in detail["cues"]] == ["Hello there", "Bye"]
    in_use = editor.delete(f"{url}/{poster.json()['id']}")
    assert in_use.status_code == 409
    assert in_use.json()["code"] == "poster_in_use"
    assert editor.delete(f"{url}/{caption.json()['id']}").status_code == 204
    assert editor.get(f"{url}/subtitle_999").status_code == 404
    assert editor.get(f"{url}/nonsense").status_code == 404
    missing = editor.post(url, {"kind": "subtitle"}, format="multipart")
    assert missing.status_code == 400


def test_old_posters_can_be_deleted(plan: Organization, editor: APIClient, s3: Any) -> None:
    video = make_video(plan)
    old = MediaFile.unscoped.create(
        organization=plan, video=video, version=1, kind=FileKind.POSTER, bucket="test-media",
        key="orgs/x/old_640.jpg", width=640,
    )  # fmt: skip
    url = f"{V1}/videos/{video.public_id}/files/poster_{old.pk}"
    assert editor.delete(url).status_code == 204
    assert not MediaFile.unscoped.filter(pk=old.pk).exists()


# ----------------------------------------------------------------------------- folders


def test_folder_crud(plan: Organization, editor: APIClient, viewer: APIClient) -> None:
    created = editor.post(f"{V1}/folders", {"name": "Courses"}, format="json")
    assert created.status_code == 201, created.content
    root = created.json()
    child = editor.post(
        f"{V1}/folders", {"name": "Module 1", "parentId": root["id"]}, format="json"
    ).json()
    assert child["parentId"] == root["id"]
    assert [f["name"] for f in viewer.get(f"{V1}/folders?parentId=root").json()] == ["Courses"]
    assert [f["name"] for f in viewer.get(f"{V1}/folders?parentId={root['id']}").json()] == [
        "Module 1"
    ]
    dup = editor.post(f"{V1}/folders", {"name": "courses"}, format="json")
    assert dup.status_code == 409
    renamed = editor.put(
        f"{V1}/folders/{child['id']}", {"name": "Intro", "parentId": None}, format="json"
    )
    assert renamed.json()["parentId"] is None
    assert renamed.json()["name"] == "Intro"
    make_video(plan, folder_id=root["id"])
    assert viewer.get(f"{V1}/folders/{root['id']}").json()["videoCount"] == 1
    assert editor.delete(f"{V1}/folders/{root['id']}").status_code == 409
    assert editor.delete(f"{V1}/folders/{child['id']}").status_code == 204


# ----------------------------------------------------------------------------- policies


def test_policy_crud(
    plan: Organization, editor: APIClient, viewer: APIClient, rival: APIClient
) -> None:
    body = {
        "name": "Course pages",
        "ttl": 600,
        "whitelisthref": "lms.example.com, *.lms.example.com",
        "ipGeo": {"allow": ["in", "US"]},
        "annotate": [{"type": "moving", "text": "{email}"}],
    }
    created = editor.post(f"{V1}/policy", body, format="json")
    assert created.status_code == 201, created.content
    policy = created.json()
    assert policy["whitelisthref"] == ["*.lms.example.com", "lms.example.com"]
    assert policy["ipGeo"] == {"allow": ["IN", "US"]}
    assert policy["offline"] == {"allowed": False}
    assert viewer.get(f"{V1}/policy").json()[0]["id"] == policy["id"]
    updated = editor.put(f"{V1}/policy/{policy['id']}", {"ttl": None}, format="json").json()
    assert updated["ttl"] is None
    assert updated["name"] == "Course pages"
    refused = editor.post(
        f"{V1}/policy", {"name": "Off", "offline": {"allowed": True}}, format="json"
    )
    assert refused.json()["code"] == "offline_unavailable"
    assert editor.post(f"{V1}/policy", {"ttl": 60}, format="json").json()["code"] == "invalid_name"

    assert rival.get(f"{V1}/policy/{policy['id']}").status_code == 404
    assert (
        rival.put(f"{V1}/policy/{policy['id']}", {"name": "Mine"}, format="json").status_code == 404
    )
    assert rival.delete(f"{V1}/policy/{policy['id']}").status_code == 404
    assert rival.get(f"{V1}/policy").json() == []
    assert viewer.delete(f"{V1}/policy/{policy['id']}").status_code == 403
    assert editor.delete(f"{V1}/policy/{policy['id']}").status_code == 204
    assert not Policy.unscoped.exists()
    entry = AuditLog.unscoped.filter(action="policy.created").get()
    assert entry.metadata["via"] == "api"
    assert entry.metadata["api_key"]


# ----------------------------------------------------------------------------- hooks


def test_hooks(plan: Organization, editor: APIClient, viewer: APIClient, rival: APIClient) -> None:
    created = editor.post(
        f"{V1}/hooks",
        {"url": "https://example.com/hook", "events": ["video:ready", "video:error"]},
        format="json",
    )
    assert created.status_code == 201, created.content
    hook = created.json()
    assert hook["secret"].startswith("whsec_")
    assert hook["events"] == ["video:ready", "video:error"]
    listed = viewer.get(f"{V1}/hooks").json()
    assert listed[0]["id"] == hook["id"]
    assert "secret" not in listed[0]
    stored = Webhook.unscoped.get()
    assert hook["secret"] not in stored.secret_encrypted

    for url, code in [
        ("http://example.com/hook", "https_required"),
        ("https://internal.example.com/hook", "private_address"),
        ("https://10.1.2.3/hook", "private_address"),
        ("https://example.com:22/hook", "invalid_url"),
    ]:
        response = editor.post(
            f"{V1}/hooks", {"url": url, "events": ["video:ready"]}, format="json"
        )
        assert response.json()["code"] == code, url
    bad_event = editor.post(
        f"{V1}/hooks", {"url": "https://example.com/h", "events": ["nope"]}, format="json"
    )
    assert bad_event.status_code == 400

    assert rival.get(f"{V1}/hooks").json() == []
    assert rival.delete(f"{V1}/hooks?id={hook['id']}").status_code == 404
    assert editor.delete(f"{V1}/hooks?id=abc").status_code == 400
    assert editor.delete(f"{V1}/hooks?id={hook['id']}").json() == {"count": 1}
    assert not Webhook.unscoped.exists()
