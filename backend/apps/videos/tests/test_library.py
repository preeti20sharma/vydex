"""Library API: listing and filters, editing, folders, tags, trash, bulk actions, Swap IDs, posters."""

from __future__ import annotations

import io
from collections.abc import Callable
from datetime import timedelta
from typing import Any

import pytest
from django.utils import timezone
from PIL import Image
from rest_framework.test import APIClient

from apps.accounts.models import Organization, User
from apps.core.models import AuditLog
from apps.core.roles import Role
from apps.core.tenancy import tenant_context
from apps.videos import services, storage
from apps.videos.models import Folder, Video, VideoStatus

from .conftest import keys

pytestmark = pytest.mark.django_db
API = "/api/app/"


def make(org: Organization, title: str, **fields: Any) -> Video:
    fields.setdefault("status", VideoStatus.READY)
    with tenant_context(org):
        video = Video.objects.create(title=title, **fields)
        video.source_key = f"{storage.video_prefix(video)}source.mp4"
        video.save(update_fields=["source_key"])
        return video


def ids(response: Any) -> list[str]:
    return [v["title"] for v in response.json()["results"]]


@pytest.fixture
def library(plan: Organization) -> dict[str, Any]:
    with tenant_context(plan):
        course = Folder.objects.create(name="Course A")
        module = Folder.objects.create(name="Module 1", parent=course)
    alpha = make(plan, "Alpha intro", folder=course, storage_bytes=300)
    beta = make(
        plan, "Beta lesson", folder=module, status=VideoStatus.PROCESSING, storage_bytes=900
    )
    gamma = make(plan, "Gamma outro", storage_bytes=100)
    services.update_video(alpha, {"tags": ["Pricing", "intro"]})
    services.update_video(gamma, {"tags": ["pricing"]})
    Video.unscoped.filter(pk=alpha.pk).update(created_at=timezone.now() - timedelta(days=3))
    return {"course": course, "module": module, "alpha": alpha, "beta": beta, "gamma": gamma}


def test_list_filters_and_sorts(owner_client: APIClient, library: dict[str, Any]) -> None:
    get = lambda q="": owner_client.get(f"{API}videos/?{q}")  # noqa: E731
    assert ids(get()) == ["Gamma outro", "Beta lesson", "Alpha intro"]
    assert ids(get("sort=oldest")) == ["Alpha intro", "Beta lesson", "Gamma outro"]
    assert ids(get("sort=name")) == ["Alpha intro", "Beta lesson", "Gamma outro"]
    assert ids(get("sort=size")) == ["Beta lesson", "Alpha intro", "Gamma outro"]
    assert ids(get("q=lesson")) == ["Beta lesson"]
    assert ids(get(f"q={library['gamma'].public_id}")) == ["Gamma outro"]
    assert ids(get("folder=root")) == ["Gamma outro"]
    assert ids(get(f"folder={library['course'].pk}")) == ["Alpha intro"]
    assert ids(get("tag=PRICING")) == ["Gamma outro", "Alpha intro"]
    assert ids(get("status=processing,failed")) == ["Beta lesson"]
    since = (timezone.now() - timedelta(days=1)).date().isoformat()
    assert ids(get(f"from={since}")) == ["Gamma outro", "Beta lesson"]
    page = get("limit=2").json()
    assert page["count"] == 3
    assert len(page["results"]) == 2
    assert page["next"]


def test_detail_has_folder_path_and_tags(owner_client: APIClient, library: dict[str, Any]) -> None:
    body = owner_client.get(f"{API}videos/{library['beta'].public_id}/").json()
    assert [f["name"] for f in body["folder_path"]] == ["Course A", "Module 1"]
    alpha = owner_client.get(f"{API}videos/{library['alpha'].public_id}/").json()
    assert alpha["tags"] == ["intro", "Pricing"]
    assert alpha["encryption"].startswith("Encrypted")


def test_edit_title_description_folder_and_tags(
    owner_client: APIClient, library: dict[str, Any]
) -> None:
    url = f"{API}videos/{library['gamma'].public_id}/"
    response = owner_client.patch(
        url,
        {
            "title": "  Final words ",
            "description": "Wrap-up.",
            "folder": library["module"].pk,
            "tags": ["Pricing", "new tag", "new  tag"],
        },
        format="json",
    )
    assert response.status_code == 200
    body = response.json()
    assert body["title"] == "Final words"
    assert body["folder"] == library["module"].pk
    assert body["tags"] == ["new tag", "Pricing"]  # existing tag reused, duplicates collapsed
    assert owner_client.patch(url, {"title": " "}, format="json").status_code == 400
    too_many = owner_client.patch(url, {"tags": [f"t{i}" for i in range(21)]}, format="json")
    assert too_many.status_code == 400


def test_folders_and_tags_endpoints(owner_client: APIClient, library: dict[str, Any]) -> None:
    folders = {f["name"]: f for f in owner_client.get(f"{API}folders/").json()}
    assert folders["Course A"]["video_count"] == 1
    assert folders["Module 1"]["parent"] == library["course"].pk
    tags = owner_client.get(f"{API}tags/").json()
    assert {"name": "Pricing", "video_count": 2} in tags

    created = owner_client.post(
        f"{API}folders/", {"name": "Module 2", "parent": library["course"].pk}
    )
    assert created.status_code == 201
    dupe = owner_client.post(f"{API}folders/", {"name": "module 2", "parent": library["course"].pk})
    assert dupe.status_code == 409
    # A folder cannot move inside its own subtree.
    cycle = owner_client.patch(
        f"{API}folders/{library['course'].pk}/", {"parent": library["module"].pk}, format="json"
    )
    assert cycle.json()["code"] == "invalid_parent"
    not_empty = owner_client.delete(f"{API}folders/{library['course'].pk}/")
    assert not_empty.status_code == 409
    assert owner_client.delete(f"{API}folders/{created.json()['id']}/").status_code == 204


def test_trash_restore_and_purge(
    owner_client: APIClient, library: dict[str, Any], s3: Any, owner: User
) -> None:
    gamma = library["gamma"]
    s3.put_object(Bucket="test-source", Key=gamma.source_key, Body=b"x")
    s3.put_object(
        Bucket="test-media", Key=f"{storage.video_prefix(gamma)}hls/master.m3u8", Body=b"x"
    )

    assert owner_client.delete(f"{API}videos/{gamma.public_id}/").status_code == 204
    assert ids(owner_client.get(f"{API}videos/")) == ["Beta lesson", "Alpha intro"]
    trash = owner_client.get(f"{API}videos/?trash=1").json()["results"]
    assert [v["title"] for v in trash] == ["Gamma outro"]
    assert trash[0]["purge_after"]
    assert owner_client.patch(f"{API}videos/{gamma.public_id}/", {"title": "x"}).status_code == 404
    assert AuditLog.unscoped.filter(action="video.trashed").count() == 1

    assert owner_client.post(f"{API}videos/{gamma.public_id}/restore/").status_code == 200
    assert owner_client.delete(f"{API}videos/{gamma.public_id}/?permanent=1").status_code == 409

    owner_client.delete(f"{API}videos/{gamma.public_id}/")
    assert owner_client.delete(f"{API}videos/{gamma.public_id}/?permanent=1").status_code == 204
    assert not Video.unscoped.filter(pk=gamma.pk).exists()
    assert keys(s3, "test-source") == []
    assert keys(s3, "test-media") == []


def test_trash_is_purged_after_seven_days(library: dict[str, Any], s3: Any) -> None:
    alpha, beta = library["alpha"], library["beta"]
    Video.unscoped.filter(pk=alpha.pk).update(deleted_at=timezone.now() - timedelta(days=8))
    Video.unscoped.filter(pk=beta.pk).update(deleted_at=timezone.now() - timedelta(days=2))
    abandoned = make(library["course"].organization, "Half upload", status=VideoStatus.UPLOADING)
    Video.unscoped.filter(pk=abandoned.pk).update(created_at=timezone.now() - timedelta(days=3))

    from workers.maintenance import purge_trash

    assert purge_trash() == 2
    remaining = set(Video.unscoped.values_list("title", flat=True))
    assert remaining == {"Beta lesson", "Gamma outro"}


def test_restore_respects_the_video_limit(owner_client: APIClient, library: dict[str, Any]) -> None:
    org = library["course"].organization
    owner_client.delete(f"{API}videos/{library['gamma'].public_id}/")
    make(org, "Fourth")
    make(org, "Fifth")  # created directly, over the trial's 4
    response = owner_client.post(f"{API}videos/{library['gamma'].public_id}/restore/")
    assert response.status_code == 402
    assert response.json()["code"] == "video_limit"


def test_bulk_actions(owner_client: APIClient, library: dict[str, Any]) -> None:
    every = [library[k].public_id for k in ("alpha", "beta", "gamma")]
    bulk = lambda body: owner_client.post(f"{API}videos/bulk/", body, format="json")  # noqa: E731
    assert bulk({"ids": every, "action": "move", "folder": library["module"].pk}).json() == {
        "count": 3
    }
    assert Video.unscoped.filter(folder=library["module"]).count() == 3
    assert bulk({"ids": every, "action": "tag", "tags": ["Spring"]}).json()["count"] == 3
    assert ids(owner_client.get(f"{API}videos/?tag=spring")) == [
        "Gamma outro",
        "Beta lesson",
        "Alpha intro",
    ]
    bulk({"ids": every[:1], "action": "untag", "tags": ["spring"]})
    assert len(ids(owner_client.get(f"{API}videos/?tag=spring"))) == 2
    assert bulk({"ids": every, "action": "move"}).status_code == 400
    assert bulk({"ids": every[:2], "action": "trash"}).json()["count"] == 2
    assert ids(owner_client.get(f"{API}videos/")) == ["Gamma outro"]
    assert bulk({"ids": every[:2], "action": "restore"}).json()["count"] == 2


def test_swap_ids(owner_client: APIClient, library: dict[str, Any]) -> None:
    a, b = library["alpha"], library["gamma"]
    response = owner_client.post(f"{API}videos/swap-ids/", {"a": a.public_id, "b": b.public_id})
    assert response.status_code == 200
    a.refresh_from_db()
    b.refresh_from_db()
    assert response.json()["a"]["id"] == a.public_id
    assert (a.title, b.title) == ("Alpha intro", "Gamma outro")
    old_a = response.json()["b"]["id"]
    assert owner_client.get(f"{API}videos/{old_a}/").json()["title"] == "Gamma outro"
    assert AuditLog.unscoped.filter(action="video.ids_swapped").exists()
    same = owner_client.post(f"{API}videos/swap-ids/", {"a": a.public_id, "b": a.public_id})
    assert same.json()["code"] == "same_video"


def test_poster_upload(owner_client: APIClient, library: dict[str, Any], s3: Any) -> None:
    image = io.BytesIO()
    Image.new("RGB", (1600, 900), "teal").save(image, "PNG")
    image.seek(0)
    image.name = "cover.png"
    video = library["alpha"]
    response = owner_client.post(
        f"{API}videos/{video.public_id}/poster/", {"file": image}, format="multipart"
    )
    assert response.status_code == 200, response.json()
    assert response.json()["poster_url"]
    video.refresh_from_db()
    assert video.poster is not None
    assert video.poster.custom
    assert video.poster.width == 1280
    names = [k.rsplit("/", 1)[1] for k in keys(s3, "test-media")]
    assert sorted(n.rsplit("_", 1)[1] for n in names) == ["1280.jpg", "320.jpg", "640.jpg"]

    bad = io.BytesIO(b"not an image")
    bad.name = "x.png"
    rejected = owner_client.post(
        f"{API}videos/{video.public_id}/poster/", {"file": bad}, format="multipart"
    )
    assert rejected.status_code == 400


def test_poster_from_frame_needs_a_ready_video(
    owner_client: APIClient,
    library: dict[str, Any],
    django_capture_on_commit_callbacks: Callable[..., Any],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    queued: list[tuple[Any, ...]] = []
    monkeypatch.setattr("workers.media.poster_from_frame.delay", lambda *a: queued.append(a))
    beta, alpha = library["beta"], library["alpha"]
    url = f"{API}videos/{beta.public_id}/poster/"
    assert owner_client.post(url, {"time": 3}, format="json").status_code == 409
    Video.unscoped.filter(pk=alpha.pk).update(duration=30)
    with django_capture_on_commit_callbacks(execute=True):
        ok = owner_client.post(
            f"{API}videos/{alpha.public_id}/poster/", {"time": 12.5}, format="json"
        )
    assert ok.status_code == 202
    assert queued == [(alpha.pk, 1, 12.5)]
    late = owner_client.post(f"{API}videos/{alpha.public_id}/poster/", {"time": 99}, format="json")
    assert late.json()["code"] == "invalid_time"


def test_roles(
    plan: Organization, library: dict[str, Any], make_member: Callable[..., User]
) -> None:
    video = library["alpha"]
    uploader = APIClient()
    uploader.force_login(make_member(plan, Role.UPLOADER))
    assert uploader.patch(f"{API}videos/{video.public_id}/", {"title": "Ok"}).status_code == 200
    assert uploader.delete(f"{API}videos/{video.public_id}/").status_code == 403
    bulk = {"ids": [video.public_id], "action": "trash"}
    assert uploader.post(f"{API}videos/bulk/", bulk, format="json").status_code == 403
    analyst = APIClient()
    analyst.force_login(make_member(plan, Role.ANALYST))
    assert analyst.get(f"{API}videos/{video.public_id}/").status_code == 200
    assert analyst.patch(f"{API}videos/{video.public_id}/", {"title": "No"}).status_code == 403
    assert analyst.post(f"{API}folders/", {"name": "X"}).status_code == 403


def test_other_organizations_videos_are_invisible(
    owner_client: APIClient, library: dict[str, Any], other_org: Organization
) -> None:
    theirs = make(other_org, "Rival secret")
    assert owner_client.get(f"{API}videos/{theirs.public_id}/").status_code == 404
    assert owner_client.delete(f"{API}videos/{theirs.public_id}/").status_code == 404
    swap = owner_client.post(
        f"{API}videos/swap-ids/", {"a": library["alpha"].public_id, "b": theirs.public_id}
    )
    assert swap.status_code == 404
    bulk = {"ids": [theirs.public_id], "action": "trash"}
    assert owner_client.post(f"{API}videos/bulk/", bulk, format="json").json() == {"count": 0}
    assert "Rival secret" not in ids(owner_client.get(f"{API}videos/?q=Rival"))
    Video.unscoped.get(pk=theirs.pk)  # untouched


# ----------------------------------------------------------------------------- original download


def test_original_download_needs_the_security_switch(
    owner_client: APIClient,
    plan: Organization,
    owner: User,
    other_org: Organization,
    make_member: Callable[..., User],
    s3: Any,
) -> None:
    from urllib.parse import parse_qs, urlparse

    from apps.analytics.security import set_original_download

    video = make(plan, "Lesson", source_filename="lesson one.mp4")
    url = f"{API}videos/{video.public_id}/original/"

    off = owner_client.post(url)
    assert off.status_code == 403
    assert off.json()["code"] == "original_download_disabled"

    with tenant_context(plan):
        set_original_download(plan, True, user=owner, request=None)
    missing = owner_client.post(url)  # the switch is on, but no file was ever stored
    assert missing.status_code == 404
    assert missing.json()["code"] == "original_unavailable"

    storage.upload_bytes(b"original", storage.source_bucket(), video.source_key, "video/mp4")
    response = owner_client.post(url)
    assert response.status_code == 200, response.content
    body = response.json()
    assert body["filename"] == "lesson one.mp4"
    assert body["expires_in"] == 300
    query = parse_qs(urlparse(body["url"]).query)
    assert query["response-content-disposition"] == ['attachment; filename="lesson one.mp4"']
    assert AuditLog.unscoped.filter(organization=plan, action="video.original_downloaded").exists()

    # Roles without edit rights, and other organizations, can't get a link.
    analyst = APIClient()
    analyst.force_login(make_member(plan, Role.ANALYST))
    assert analyst.post(url).status_code == 403
    rival = APIClient()
    rival.force_login(make_member(other_org, Role.OWNER))
    assert rival.post(url).status_code == 404

    # Switched off again (or expired): refused at once.
    with tenant_context(plan):
        set_original_download(plan, False, user=owner, request=None)
    assert owner_client.post(url).status_code == 403
