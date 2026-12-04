"""GDPR data export and organization delete, end to end through the dashboard API."""

from __future__ import annotations

import io
import json
import zipfile
from collections.abc import Callable
from datetime import timedelta
from typing import Any

import pytest
from django.core import mail
from django.core.files.storage import default_storage
from django.core.management import call_command
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts import gdpr
from apps.accounts.models import DataExport, Membership, Organization, User
from apps.billing.models import Invoice
from apps.core.roles import Role
from apps.developers.models import ApiKey
from apps.developers.services import create_key
from apps.videos import storage
from apps.videos.models import Video
from apps.videos.tests.conftest import s3  # noqa: F401  (fixture)

pytestmark = pytest.mark.django_db
APP = "/api/app/"


@pytest.fixture
def demo(s3: Any) -> tuple[Organization, APIClient]:  # noqa: F811
    with override_settings(DEBUG=True):
        call_command("seed_demo")
    org = Organization.objects.get(slug="demo-academy")
    client = APIClient()
    client.force_login(User.objects.get(email="demo@vaultstream.dev"))
    return org, client


def _member(org: Organization, role: str, make_member: Callable[..., User]) -> APIClient:
    client = APIClient()
    client.force_login(make_member(org, role))
    return client


def test_export_end_to_end(
    demo: tuple[Organization, APIClient],
    make_member: Callable[..., User],
    django_capture_on_commit_callbacks: Any,
) -> None:
    org, owner = demo
    with django_capture_on_commit_callbacks(execute=True):
        response = owner.post(f"{APP}organization/exports/")
    assert response.status_code == 202, response.content
    export = DataExport.unscoped.get(pk=response.json()["id"])
    assert export.status == DataExport.Status.READY
    assert export.expires_at
    assert export.expires_at > timezone.now() + timedelta(days=6)
    assert [m.to for m in mail.outbox][-1] == ["demo@vaultstream.dev"]
    assert "data export" in mail.outbox[-1].subject

    listed = owner.get(f"{APP}organization/exports/").json()
    assert listed[0]["status"] == "ready"
    assert listed[0]["size"] > 0

    download = owner.get(f"{APP}organization/exports/{export.pk}/download/")
    assert download.status_code == 200
    assert download["Content-Type"] == "application/zip"
    archive = zipfile.ZipFile(io.BytesIO(b"".join(download.streaming_content)))  # type: ignore[attr-defined]
    names = set(archive.namelist())
    assert {"manifest.json", "organization.json", "members.json", "videos_video.json"} <= names
    assert {"videos_subtitle.json", "live_livestream.json", "billing_invoice.json"} <= names
    assert {"support_ticket.json", "support_ticketmessage.json", "core_auditlog.json"} <= names
    assert "license_contentkey.json" not in names
    videos = json.loads(archive.read("videos_video.json"))
    assert len(videos) == Video.unscoped.filter(organization=org).count() >= 12
    members = json.loads(archive.read("members.json"))
    assert "demo@vaultstream.dev" in {m["email"] for m in members}
    # Secrets never leave.
    for name in names:
        text = archive.read(name).decode()
        for word in ("key_hash", "secret_encrypted", "token_hash", "fairplay_certificate"):
            assert word not in text, (name, word)
    keys = json.loads(archive.read("developers_apikey.json"))
    assert keys
    assert all("key_hash" not in k for k in keys)

    # Asking again at once is refused; analysts and other organizations can't see exports.
    again = owner.post(f"{APP}organization/exports/")
    assert again.status_code == 409
    assert again.json()["code"] == "export_recent"
    analyst = _member(org, Role.ANALYST, make_member)
    assert analyst.get(f"{APP}organization/exports/").status_code == 403
    assert analyst.get(f"{APP}organization/exports/{export.pk}/download/").status_code == 403
    admin = _member(org, Role.ADMIN, make_member)
    assert admin.get(f"{APP}organization/exports/{export.pk}/download/").status_code == 200

    # Expiry deletes the file and the link stops working.
    DataExport.unscoped.filter(pk=export.pk).update(expires_at=timezone.now())
    assert gdpr.expire_exports() == 1
    assert not default_storage.exists(export.file_name)
    gone = owner.get(f"{APP}organization/exports/{export.pk}/download/")
    assert gone.status_code == 409


def test_delete_organization_end_to_end(
    demo: tuple[Organization, APIClient],
    make_member: Callable[..., User],
    django_capture_on_commit_callbacks: Any,
) -> None:
    org, owner = demo
    secret = create_key(org, "Server", "editor", None).secret
    server = APIClient()
    server.credentials(HTTP_AUTHORIZATION=f"Apisecret {secret}")
    assert server.get("/v1/videos").status_code == 200
    video = Video.unscoped.filter(organization=org).first()
    assert video is not None
    source = f"orgs/{org.pk}/videos/{video.pk}/v1/source.mp4"
    storage.upload_bytes(b"x", storage.source_bucket(), source, "video/mp4")
    storage.upload_bytes(b"y", storage.media_bucket(), f"orgs/{org.pk}/videos/{video.pk}/v1/hls/a.ts",
                         "video/mp2t")  # fmt: skip

    admin = _member(org, Role.ADMIN, make_member)
    assert (
        admin.post(f"{APP}organization/delete/", {"confirm": org.name}, format="json").status_code
        == 403
    )
    wrong = owner.post(f"{APP}organization/delete/", {"confirm": "Demo"}, format="json")
    assert wrong.status_code == 400
    assert wrong.json()["code"] == "confirmation_mismatch"

    other = Organization.objects.create(name="Second org")
    with django_capture_on_commit_callbacks(execute=False) as callbacks:
        response = owner.post(f"{APP}organization/delete/", {"confirm": org.name}, format="json")
    assert response.status_code == 204
    # Switched off at once, before the purge runs.
    org.refresh_from_db()
    assert not org.is_active
    assert not ApiKey.unscoped.filter(organization=org, revoked_at__isnull=True).exists()
    assert server.get("/v1/videos").status_code == 401
    me = owner.get(f"{APP}me/").json()
    assert me["organizations"] == []

    for callback in callbacks:  # now the purge
        callback()
    # Demo Academy has paid invoices, which are kept for tax on an anonymous tombstone.
    tombstone = Organization.objects.get(pk=org.pk)
    assert (tombstone.name, tombstone.is_active) == ("Deleted organization", False)
    assert Invoice.unscoped.filter(organization=org).exists()
    for model in gdpr.tenant_models():
        if model._meta.label not in gdpr.RETAINED_MODELS:
            assert not model.unscoped.filter(organization=org).exists(), model.__name__
    assert not Video.unscoped.filter(organization_id=org.pk).exists()
    assert not Membership.objects.filter(organization_id=org.pk).exists()
    for bucket in (storage.source_bucket(), storage.media_bucket()):
        assert not list(storage.iter_objects(bucket, f"orgs/{org.pk}/"))
    assert User.objects.filter(email="demo@vaultstream.dev").exists()  # people keep their login
    assert Organization.objects.filter(pk=other.pk).exists()


def test_purge_never_touches_an_active_organization(org: Organization) -> None:
    assert gdpr.purge_organization(str(org.pk)) is False
    assert Organization.objects.filter(pk=org.pk).exists()


@pytest.mark.usefixtures("s3")
def test_purge_deletes_an_organization_without_invoices(org: Organization) -> None:
    Organization.objects.filter(pk=org.pk).update(is_active=False)
    assert gdpr.purge_organization(str(org.pk)) is True
    assert not Organization.objects.filter(pk=org.pk).exists()


# ----------------------------------------------------------------------------- load test setup


def test_loadtest_setup_makes_working_keys_and_a_playable_clip(tmp_path: Any) -> None:
    out = tmp_path / "target.json"
    with override_settings(DEBUG=True):
        call_command("seed_demo")
        call_command("loadtest_setup", "--keys", "3", "--fake-media", "--out", str(out))
        call_command("loadtest_setup", "--keys", "2", "--fake-media", "--out", str(out))
    target = json.loads(out.read_text())
    assert len(target["keys"]) == 2
    assert len(target["videos"]) == 1
    org = Organization.objects.get(slug="demo-academy")
    live = ApiKey.unscoped.filter(organization=org, name__startswith="Load test ")
    assert live.filter(revoked_at__isnull=True).count() == 2  # the first run's keys are revoked

    server = APIClient()
    server.credentials(HTTP_AUTHORIZATION=f"Apisecret {target['keys'][0]}")
    minted = server.post(f"/v1/videos/{target['videos'][0]}/otp", {}, format="json")
    assert minted.status_code == 200, minted.content
    session = APIClient().post("/v1/playback/session", minted.json(), format="json")
    assert session.status_code == 200, session.content


def test_loadtest_setup_refuses_without_debug(tmp_path: Any) -> None:
    from django.core.management.base import CommandError

    with pytest.raises(CommandError):
        call_command("loadtest_setup", "--fake-media", "--out", str(tmp_path / "t.json"))
