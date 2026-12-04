"""Account-wide security settings: whitelists, country and IP lists, original download, FairPlay."""

from __future__ import annotations

import datetime as dt
from typing import Any

import pytest
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import NameOID
from django.core import mail
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import Organization, User
from apps.analytics import security
from apps.analytics.models import SecuritySettings
from apps.core.models import AuditLog
from apps.license.keys import decrypt_text

from .conftest import APP, Packaged, device, mint, start

pytestmark = pytest.mark.django_db
URL = f"{APP}security/settings/"


def put(client: APIClient, **body: Any) -> Any:
    return client.put(URL, body, format="json")


def test_defaults_and_validation(owner_client: APIClient) -> None:
    body = owner_client.get(URL).json()
    assert body == {
        "domains": [], "override_whitelists": False, "country_mode": "off", "countries": [],
        "ip_mode": "off", "ips": [],
        "original_download": {"enabled": False, "expires_at": None, "enabled_by": None},
    }  # fmt: skip
    assert put(owner_client, domains=["not a domain!"]).json()["code"] == "invalid_rules"
    assert put(owner_client, countries=["XX1"]).status_code == 400
    assert put(owner_client, ips=["300.1.1.1"]).json()["code"] == "invalid_rules"
    assert put(owner_client, override_whitelists=True).json()["code"] == "domains_required"
    saved = put(owner_client, domains=["https://Example.com/x", "*.school.test"], countries=["fr"])
    assert saved.status_code == 200, saved.content
    assert sorted(saved.json()["domains"]) == ["*.school.test", "example.com"]
    assert saved.json()["countries"] == ["FR"]
    assert AuditLog.unscoped.filter(action="security.settings_changed").exists()


def test_account_whitelist_applies_on_top_of_the_otp(
    owner_client: APIClient, server: APIClient, player: APIClient, packaged: Packaged
) -> None:
    put(owner_client, domains=["example.com"])
    video = packaged.video
    elsewhere = start(player, mint(server, video), ancestorOrigins=["https://evil.test"])
    assert elsewhere.json()["code"] == "org_domain_not_allowed"
    assert start(player, mint(server, video)).json()["code"] == "domain_unknown"
    ok = start(player, mint(server, video), ancestorOrigins=["https://www.example.com"])
    assert ok.status_code == 200
    # The OTP's own whitelist still applies as well:
    both = start(player, mint(server, video, whitelisthref="other.test"),
                 ancestorOrigins=["https://example.com"])  # fmt: skip
    assert both.json()["code"] == "domain_not_allowed"


def test_override_replaces_the_otp_whitelist(
    owner_client: APIClient, server: APIClient, player: APIClient, packaged: Packaged
) -> None:
    assert put(owner_client, domains=["example.com"], override_whitelists=True).status_code == 200
    minted = mint(server, packaged.video, whitelisthref="other.test")
    assert start(player, minted, ancestorOrigins=["https://example.com"]).status_code == 200
    minted = mint(server, packaged.video, whitelisthref="other.test")
    refused = start(player, minted, ancestorOrigins=["https://other.test"])
    assert refused.json()["code"] == "domain_not_allowed"


@override_settings(GEOIP_COUNTRY_HEADER="CloudFront-Viewer-Country")
def test_country_lists(owner_client: APIClient, server: APIClient, packaged: Packaged) -> None:
    french = device(1, HTTP_CLOUDFRONT_VIEWER_COUNTRY="FR")
    indian = device(2, HTTP_CLOUDFRONT_VIEWER_COUNTRY="IN")
    unknown = device(3)
    put(owner_client, country_mode="block", countries=["FR"])
    assert start(french, mint(server, packaged.video)).json()["code"] == "country_not_allowed"
    assert start(indian, mint(server, packaged.video)).status_code == 200
    assert start(unknown, mint(server, packaged.video)).json()["code"] == "country_unknown"
    put(owner_client, country_mode="allow", countries=["FR"])
    assert start(french, mint(server, packaged.video)).status_code == 200
    assert start(indian, mint(server, packaged.video)).json()["code"] == "country_not_allowed"
    put(owner_client, country_mode="off")
    assert start(unknown, mint(server, packaged.video)).status_code == 200


def test_ip_lists(owner_client: APIClient, server: APIClient, packaged: Packaged) -> None:
    put(owner_client, ip_mode="block", ips=["198.51.100.0/30"])
    assert start(device(1), mint(server, packaged.video)).json()["code"] == "ip_not_allowed"
    assert start(device(9), mint(server, packaged.video)).status_code == 200
    put(owner_client, ip_mode="allow", ips=["198.51.100.9"])
    assert start(device(9), mint(server, packaged.video)).status_code == 200
    assert start(device(1), mint(server, packaged.video)).json()["code"] == "ip_not_allowed"


def test_original_download_for_24_hours(
    owner_client: APIClient, owner: User, plan: Organization, make_member: Any
) -> None:
    admin: User = make_member(plan, "admin")
    make_member(plan, "uploader")
    url = f"{APP}security/original-download/"
    body = owner_client.post(url, {"enabled": True}, format="json").json()
    assert body["original_download"]["enabled"] is True
    assert body["original_download"]["enabled_by"] == owner.display_name
    expires = dt.datetime.fromisoformat(body["original_download"]["expires_at"])
    assert dt.timedelta(hours=23) < expires - timezone.now() <= dt.timedelta(hours=24)
    assert security.original_download_enabled(plan.pk)
    [email] = mail.outbox
    assert sorted(email.to) == sorted([owner.email, admin.email])
    assert plan.name in email.body
    assert "switches itself off" in email.body
    assert AuditLog.unscoped.filter(action="security.original_download_enabled").exists()

    SecuritySettings.unscoped.filter(organization=plan).update(
        original_download_until=timezone.now() - dt.timedelta(seconds=1)
    )
    assert security.expire_original_downloads() == 1
    assert security.expire_original_downloads() == 0
    assert not security.original_download_enabled(plan.pk)
    assert AuditLog.unscoped.filter(action="security.original_download_expired").exists()

    owner_client.post(url, {"enabled": True}, format="json")
    off = owner_client.post(url, {"enabled": False}, format="json").json()
    assert off["original_download"]["enabled"] is False
    assert AuditLog.unscoped.filter(action="security.original_download_disabled").exists()


def _certificate(days: int = 365) -> tuple[bytes, bytes]:
    key = ec.generate_private_key(ec.SECP256R1())
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "FairPlay Streaming: Test")])
    now = dt.datetime.now(dt.UTC)
    cert = (
        x509.CertificateBuilder()
        .subject_name(name)
        .issuer_name(name)
        .public_key(key.public_key())
        .serial_number(0xABC123)
        .not_valid_before(now - dt.timedelta(days=400))
        .not_valid_after(now + dt.timedelta(days=days))
        .sign(key, hashes.SHA256())
    )
    return cert.public_bytes(serialization.Encoding.DER), cert.public_bytes(
        serialization.Encoding.PEM
    )


def test_fairplay_certificate(owner_client: APIClient, plan: Organization) -> None:
    url = f"{APP}security/fairplay/"
    status = owner_client.get(url).json()
    assert status["available"] is False
    assert status["status"] == "provider_required"
    assert status["certificate"] is None

    der, pem = _certificate()
    upload = SimpleUploadedFile("fairplay.cer", der, "application/pkix-cert")
    body = owner_client.post(url, {"certificate": upload}, format="multipart").json()
    cert = body["certificate"]
    assert cert["filename"] == "fairplay.cer"
    assert cert["serial"] == "abc123"
    assert "FairPlay Streaming" in cert["subject"]
    row = SecuritySettings.unscoped.get(organization=plan)
    assert row.fairplay_certificate
    assert "MII" not in row.fairplay_certificate  # encrypted
    assert decrypt_text(row.fairplay_certificate)

    pem_upload = SimpleUploadedFile("fairplay.pem", pem, "application/x-pem-file")
    assert (
        owner_client.post(url, {"certificate": pem_upload}, format="multipart").status_code == 200
    )

    junk = SimpleUploadedFile("x.cer", b"not a certificate", "application/octet-stream")
    response = owner_client.post(url, {"certificate": junk}, format="multipart")
    assert response.json()["code"] == "invalid_certificate"
    expired_der, _ = _certificate(days=-1)
    expired = SimpleUploadedFile("old.cer", expired_der, "application/pkix-cert")
    response = owner_client.post(url, {"certificate": expired}, format="multipart")
    assert response.json()["code"] == "certificate_expired"
    huge = SimpleUploadedFile("big.cer", b"0" * (security.MAX_CERTIFICATE_BYTES + 1))
    response = owner_client.post(url, {"certificate": huge}, format="multipart")
    assert response.json()["code"] == "invalid_certificate"

    assert owner_client.delete(url).json()["certificate"] is None
    actions = set(AuditLog.unscoped.filter(organization=plan).values_list("action", flat=True))
    assert {
        "security.fairplay_certificate_uploaded",
        "security.fairplay_certificate_deleted",
    } <= actions


def test_security_settings_are_per_organization(
    owner_client: APIClient, other_org: Organization, make_member: Any
) -> None:
    put(owner_client, domains=["example.com"], ip_mode="block", ips=["192.0.2.1"])
    owner_client.post(f"{APP}security/original-download/", {"enabled": True}, format="json")
    der, _ = _certificate()
    owner_client.post(
        f"{APP}security/fairplay/",
        {"certificate": SimpleUploadedFile("f.cer", der)},
        format="multipart",
    )
    api_client = APIClient()
    api_client.force_login(make_member(other_org, "owner"))
    theirs = api_client.get(URL).json()
    assert theirs["domains"] == []
    assert theirs["ips"] == []
    assert theirs["original_download"]["enabled"] is False
    assert api_client.get(f"{APP}security/fairplay/").json()["certificate"] is None
    api_client.put(URL, {"domains": ["rival.test"], "override_whitelists": True}, format="json")
    api_client.delete(f"{APP}security/fairplay/")
    mine = owner_client.get(URL).json()
    assert mine["domains"] == ["example.com"]
    assert mine["override_whitelists"] is False
    assert owner_client.get(f"{APP}security/fairplay/").json()["certificate"] is not None
