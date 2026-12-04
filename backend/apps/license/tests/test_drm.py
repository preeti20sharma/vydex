"""The multi-DRM adapter: providers, packaging with provider keys, the session's ``drm`` block,
the Widevine/PlayReady/FairPlay license endpoints, FairPlay gating and offline rentals."""

from __future__ import annotations

import base64
import json
import struct
import time
from collections.abc import Callable, Iterator
from typing import Any

import pytest
from django.core.cache import cache
from django.test import override_settings
from rest_framework.test import APIClient

from apps.accounts.models import Organization, User
from apps.analytics.models import SecuritySettings
from apps.billing.models import Subscription
from apps.core.tenancy import tenant_context
from apps.developers.models import ApiKeyLevel
from apps.developers.services import create_key
from apps.license import drm, providers
from apps.license.checks import drm_provider_usable
from apps.license.keys import encrypt_text, generate_key, wrap
from apps.license.models import ContentKey
from apps.license.providers import (
    DRM_WRAPPING,
    LicensePolicy,
    LicenseRequest,
    MockDrmProvider,
    ProviderNotConfigured,
)
from apps.playback.models import Policy
from apps.videos import storage
from apps.videos.models import Video, VideoStatus
from apps.videos.tests.conftest import FakeTools, fake_tools, keys, plan, s3  # noqa: F401
from apps.videos.tests.test_uploads import upload
from workers.packaging import drm_key

pytestmark = pytest.mark.django_db
MOCK = override_settings(DRM_PROVIDER="mock")


@pytest.fixture(autouse=True)
def _fresh_cache() -> Iterator[None]:
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def mock_drm() -> Iterator[None]:
    with MOCK:
        yield


def paid(org: Organization, plan_id: str = "pro") -> None:
    """Turn the trial into a paid plan (FairPlay and offline included on Pro)."""
    Subscription.unscoped.filter(organization=org).update(plan_id=plan_id, excluded_features=[])
    cache.clear()


def store_certificate(org: Organization, der: bytes = b"\x30\x82fake-apple-cert") -> bytes:
    SecuritySettings.unscoped.update_or_create(
        organization=org,
        defaults={"fairplay_certificate": encrypt_text(base64.b64encode(der).decode())},
    )
    return der


def drm_video(org: Organization, s3_client: Any) -> Video:
    """A ready video packaged with the mock provider's keys (rows as the worker writes them)."""
    with tenant_context(org):
        video = Video.objects.create(title="DRM lesson", status=VideoStatus.READY, duration=20)
    provider = MockDrmProvider()
    drm_key(video, "hls", provider)
    drm_key(video, "dash", provider)
    prefix = storage.video_prefix(video)
    bucket = storage.media_bucket()
    storage.upload_bytes(b"#EXTM3U\n", bucket, f"{prefix}hls/master.m3u8", "application/x-mpegurl")
    storage.upload_bytes(b"<MPD/>", bucket, f"{prefix}dash/manifest.mpd", "application/dash+xml")
    return video


@pytest.fixture
def server(plan: Organization, owner: User) -> APIClient:  # noqa: F811
    client = APIClient()
    secret = create_key(plan, "Server", ApiKeyLevel.OTP_CREATOR, owner).secret
    client.credentials(HTTP_AUTHORIZATION=f"Apisecret {secret}")
    return client


@pytest.fixture
def player() -> APIClient:
    return APIClient(HTTP_USER_AGENT="Mozilla/5.0 Player test", REMOTE_ADDR="203.0.113.7")


def mint(server: APIClient, video: Video, **body: Any) -> Any:
    return server.post(f"/v1/videos/{video.public_id}/otp", body, format="json")


def session_for(server: APIClient, player: APIClient, video: Video, **body: Any) -> Any:
    minted = mint(server, video, **body)
    assert minted.status_code == 200, minted.content
    data = minted.json()
    return player.post(
        "/v1/playback/session",
        {"otp": data["otp"], "playbackInfo": data["playbackInfo"]},
        format="json",
    )


def bearer(token: str) -> APIClient:
    return APIClient(HTTP_AUTHORIZATION=f"Bearer {token}")


def challenge(client: APIClient, system: str, body: bytes = b"cdm-challenge", **query: str) -> Any:
    qs = "&".join(f"{k}={v}" for k, v in query.items())
    url = f"/license/v1/{system}" + (f"?{qs}" if qs else "")
    return client.post(url, body, content_type="application/octet-stream")


# ----------------------------------------------------------------------------- providers


def test_provider_selection_and_vendor_stubs() -> None:
    with override_settings(DRM_PROVIDER="none"):
        assert providers.get_provider().name == "clearkey"
        assert providers.drm_provider() is None
        assert providers.describe()["configured"] is False
    with MOCK:
        provider = providers.drm_provider()
        assert provider is not None
        assert provider.name == "mock"
        assert providers.describe() == {
            "name": "mock",
            "label": "Mock DRM (testing only)",
            "configured": True,
            "systems": ["widevine", "playready", "fairplay"],
            "persistent_licenses": True,
        }
    for name, cls in providers.VENDORS.items():
        with override_settings(DRM_PROVIDER=name):
            stub = providers.get_provider()
            assert isinstance(stub, cls)
            assert providers.drm_provider() is None  # a stub never turns DRM on
            with pytest.raises(ProviderNotConfigured) as error:
                stub.get_keys("content")
            message = str(error.value)
            assert "stub" in message
            assert cls.required_settings[0] in message  # names what it would need
            with pytest.raises(ProviderNotConfigured):
                stub.license_proxy(
                    LicenseRequest(
                        "widevine", b"x", "c", "k", drm.license_policy({}, persistent=False)
                    )
                )
    with override_settings(DRM_PROVIDER="acme"):
        with pytest.raises(ProviderNotConfigured, match="Unknown DRM_PROVIDER"):
            providers.get_provider()
        assert providers.drm_provider() is None
    with pytest.raises(ProviderNotConfigured):
        providers.ClearKeyProvider().license_proxy(
            LicenseRequest("widevine", b"x", "c", "k", drm.license_policy({}, persistent=False))
        )


def test_mock_keys_are_deterministic_with_real_pssh_boxes() -> None:
    provider = MockDrmProvider()
    first, again = provider.get_keys("vid-v1-dash"), provider.get_keys("vid-v1-dash")
    other = provider.get_keys("vid-v1-hls")
    assert (first.kid, first.key, first.iv) == (again.kid, again.key, again.iv)
    assert first.kid != other.kid
    assert first.key != other.key
    assert len(first.kid) == 32
    assert len(first.key) == 16
    assert len(first.iv) == 32
    assert first.systems["fairplay"].key_uri == "skd://vid-v1-dash"

    boxes = bytes.fromhex(first.pssh_hex(providers.CENC_SYSTEMS))
    seen = []
    while boxes:
        size = struct.unpack(">I", boxes[:4])[0]
        assert boxes[4:8] == b"pssh"
        seen.append(boxes[12:28].hex())
        boxes = boxes[size:]
    assert seen == [providers.SYSTEM_IDS["widevine"], providers.SYSTEM_IDS["playready"]]
    widevine = base64.b64decode(first.systems["widevine"].pssh)
    assert bytes.fromhex(first.kid) in widevine


@pytest.mark.parametrize(
    ("name", "ids"),
    [("none", []), ("mock", ["license.E003"]), ("acme", ["license.E004"]), ("ezdrm", ["license.W001"])],
)  # fmt: skip
def test_deploy_check_flags_mock_unknown_and_stub_providers(name: str, ids: list[str]) -> None:
    with override_settings(DRM_PROVIDER=name):
        assert [m.id for m in drm_provider_usable(None)] == ids


# ----------------------------------------------------------------------------- packaging


def test_pipeline_packages_cenc_and_cbcs_with_provider_keys(
    owner_client: APIClient,
    plan: Organization,  # noqa: F811
    s3: Any,  # noqa: F811
    fake_tools: FakeTools,  # noqa: F811
    mock_drm: None,
    django_capture_on_commit_callbacks: Callable[..., Any],
) -> None:
    with django_capture_on_commit_callbacks(execute=True):
        video_id = upload(owner_client).json()["id"]
    video = Video.unscoped.get(public_id=video_id)
    assert video.status == VideoStatus.READY, (video.error_code, video.error_message)

    rows = {k.package: k for k in ContentKey.unscoped.filter(video=video)}
    assert set(rows) == {"hls", "dash"}
    provider = MockDrmProvider()
    for package, row in rows.items():
        assert row.wrapping == DRM_WRAPPING
        assert row.encrypted_key == ""  # the provider holds the key
        assert row.kid == provider.get_keys(drm.content_id(video, package)).kid

    packager = [c for c in fake_tools.commands if c[0].endswith("packager")]
    assert len(packager) == 2
    hls, dash = packager
    assert hls[hls.index("--protection_scheme") + 1] == "cbcs"
    assert hls[hls.index("--hls_key_uri") + 1] == f"skd://{drm.content_id(video, 'hls')}"
    assert dash[dash.index("--protection_scheme") + 1] == "cenc"
    assert dash[dash.index("--pssh") + 1]
    assert not [c for c in fake_tools.commands if "-hls_key_info_file" in c], "no AES-128 HLS"

    media = keys(s3, "test-media")
    base = storage.video_prefix(video)
    assert f"{base}hls/master.m3u8" in media
    assert f"{base}hls/1080p/index.m3u8" in media
    assert f"{base}dash/manifest.mpd" in media
    detail = owner_client.get(f"/api/app/videos/{video_id}/").json()
    assert detail["encryption"] == "DRM (Widevine, PlayReady, FairPlay)"


def test_pipeline_stays_encrypted_without_a_configured_provider(
    owner_client: APIClient,
    plan: Organization,  # noqa: F811
    s3: Any,  # noqa: F811
    fake_tools: FakeTools,  # noqa: F811
    django_capture_on_commit_callbacks: Callable[..., Any],
) -> None:
    with (
        override_settings(DRM_PROVIDER="pallycon"),
        django_capture_on_commit_callbacks(execute=True),
    ):
        video_id = upload(owner_client).json()["id"]
    video = Video.unscoped.get(public_id=video_id)
    assert video.status == VideoStatus.READY
    assert set(ContentKey.unscoped.filter(video=video).values_list("wrapping", flat=True)) == {
        "local"
    }
    assert [c for c in fake_tools.commands if "-hls_key_info_file" in c]
    detail = owner_client.get(f"/api/app/videos/{video_id}/").json()
    assert detail["encryption"].startswith("Encrypted")


# ----------------------------------------------------------------------------- sessions


def test_session_lists_drm_systems_and_licenses_go_through_the_provider(
    server: APIClient, player: APIClient, plan: Organization, s3: Any, mock_drm: None  # noqa: F811
) -> None:
    paid(plan)
    store_certificate(plan)
    video = drm_video(plan, s3)
    response = session_for(server, player, video, userId="learner-1")
    assert response.status_code == 200, response.content
    body = response.json()
    assert body["encryption"] == "DRM (Widevine, PlayReady, FairPlay)"
    block = body["drm"]
    assert block["provider"] == "mock"
    assert block["systems"] == ["widevine", "playready", "fairplay"]
    assert block["licenseUrls"] == {
        "widevine": "http://testserver/license/v1/widevine",
        "playready": "http://testserver/license/v1/playready",
        "fairplay": "http://testserver/license/v1/fairplay",
    }
    assert block["fairplayCertificateUrl"] == "http://testserver/license/v1/fairplay/certificate"
    assert block["offline"] == {"allowed": False, "rentalSeconds": 0}
    token = body["sessionToken"]
    client = bearer(token)

    for system, package in (("widevine", "dash"), ("playready", "dash"), ("fairplay", "hls")):
        license_ = challenge(client, system)
        assert license_.status_code == 200, license_.content
        assert license_["Cache-Control"] == "no-store"
        data = json.loads(license_.content)
        assert data["mock"] is True
        assert data["system"] == system
        assert data["contentId"] == drm.content_id(video, package)
        assert data["userId"] == "learner-1"
        assert data["persistent"] is False
        assert "key" not in data  # a license, never the raw key

    certificate = client.get("/license/v1/fairplay/certificate")
    assert certificate.status_code == 200
    assert certificate.content == b"\x30\x82fake-apple-cert"

    # The Encrypted-tier endpoints never release a DRM provider's key.
    kid = ContentKey.unscoped.get(video=video, package="dash").kid
    kid_b64 = base64.urlsafe_b64encode(bytes.fromhex(kid)).rstrip(b"=").decode()
    clearkey = client.post("/license/v1/clearkey", {"kids": [kid_b64]}, format="json")
    assert clearkey.status_code == 403
    assert player.get(f"/license/v1/keys/{kid}?session={token}").status_code == 403

    # Session checks first, exactly as for ClearKey.
    assert challenge(APIClient(), "widevine").status_code == 401
    assert challenge(bearer("x" * 43), "widevine").json()["code"] == "session_invalid"
    assert challenge(client, "widevine", b"").json()["code"] == "invalid_request"
    assert challenge(client, "widevine", b"x" * (drm.MAX_CHALLENGE_BYTES + 1)).status_code == 400


def test_fairplay_needs_the_plan_and_the_certificate(
    server: APIClient, player: APIClient, plan: Organization, s3: Any, mock_drm: None  # noqa: F811
) -> None:
    video = drm_video(plan, s3)
    store_certificate(plan)
    # The trial excludes FairPlay (plans.json); Widevine and PlayReady still play.
    body = session_for(server, player, video).json()
    assert body["drm"]["systems"] == ["widevine", "playready"]
    assert body["encryption"] == "DRM (Widevine, PlayReady)"
    assert body["drm"]["fairplayCertificateUrl"] is None
    client = bearer(body["sessionToken"])
    refused = challenge(client, "fairplay")
    assert refused.status_code == 402
    assert refused.json()["code"] == "plan_feature_unavailable"
    assert client.get("/license/v1/fairplay/certificate").status_code == 402

    # A paid plan without a certificate: no FairPlay either.
    paid(plan)
    SecuritySettings.unscoped.filter(organization=plan).update(fairplay_certificate="")
    body = session_for(server, player, video).json()
    assert body["drm"]["systems"] == ["widevine", "playready"]
    assert challenge(bearer(body["sessionToken"]), "fairplay").json()["code"] == "drm_not_enabled"


def test_drm_endpoints_answer_503_without_a_provider(
    server: APIClient, player: APIClient, plan: Organization, s3: Any, packaged: Any  # noqa: F811
) -> None:
    body = session_for(server, player, packaged.video).json()
    assert body["encryption"] == "Encrypted"
    assert body["drm"] == {
        "provider": None,
        "systems": [],
        "licenseUrls": {},
        "fairplayCertificateUrl": None,
        "offline": {"allowed": False, "rentalSeconds": 0},
    }
    client = bearer(body["sessionToken"])
    for system in ("widevine", "playready", "fairplay"):
        response = challenge(client, system)
        assert response.status_code == 503
        assert response.json()["code"] == "drm_unavailable"
    assert client.get("/license/v1/fairplay/certificate").status_code == 503
    # A configured provider still can't license a video packaged without DRM.
    with MOCK:
        assert challenge(client, "widevine").json()["code"] == "drm_not_enabled"


def test_drm_video_is_refused_when_the_provider_goes_away(
    server: APIClient, player: APIClient, plan: Organization, s3: Any  # noqa: F811
) -> None:
    video = drm_video(plan, s3)
    response = session_for(server, player, video)
    assert response.status_code == 503
    assert response.json()["code"] == "drm_unavailable"


def test_drm_licenses_are_scoped_to_the_sessions_organization(
    server: APIClient,
    player: APIClient,
    plan: Organization,  # noqa: F811
    other_org: Organization,
    s3: Any,  # noqa: F811
    mock_drm: None,
) -> None:
    paid(plan)
    video = drm_video(plan, s3)
    token = session_for(server, player, video).json()["sessionToken"]
    # Another organization's server cannot mint an OTP for this video.
    from apps.billing.services import start_trial

    start_trial(other_org)
    other_owner = User.objects.create_user(email="rival@example.com", password="x" * 12)
    other_secret = create_key(other_org, "Rival", ApiKeyLevel.OTP_CREATOR, other_owner).secret
    rival = APIClient(HTTP_AUTHORIZATION=f"Apisecret {other_secret}")
    assert mint(rival, video).status_code == 404
    # The license names this session's own content, whatever the body says.
    data = json.loads(challenge(bearer(token), "widevine", b"other-content").content)
    assert data["contentId"] == drm.content_id(video, "dash")


# ----------------------------------------------------------------------------- offline


def test_offline_stays_refused_without_persistent_licenses(
    server: APIClient, plan: Organization, s3: Any, packaged: Any  # noqa: F811
) -> None:
    response = mint(server, packaged.video, offline={"allowed": True, "rentalSeconds": 86400})
    assert response.status_code == 400
    assert response.json()["code"] == "offline_unavailable"
    for name in providers.VENDORS:  # stubs issue no persistent licenses
        with override_settings(DRM_PROVIDER=name):
            response = mint(server, packaged.video, offline={"allowed": True})
            assert response.json()["code"] == "offline_unavailable"
    assert mint(server, packaged.video, offline={"allowed": False}).status_code == 200


def test_offline_otp_rules(
    server: APIClient,
    plan: Organization,  # noqa: F811
    s3: Any,  # noqa: F811
    packaged: Any,
    mock_drm: None,
) -> None:
    video = drm_video(plan, s3)
    # A video packaged without DRM can't be downloaded.
    assert mint(server, packaged.video, offline={"allowed": True}).json()["code"] == (
        "offline_unavailable"
    )
    for bad in ({"allowed": "yes"}, {"allowed": True, "rentalSeconds": 10}, "on"):
        assert mint(server, video, offline=bad).json()["code"] == "invalid_offline"
    assert mint(server, video, offline={"allowed": True, "rentalSeconds": 3600}).status_code == 200
    # Starter has no offline downloads.
    paid(plan, "starter")
    refused = mint(server, video, offline={"allowed": True})
    assert refused.status_code == 402
    assert refused.json()["code"] == "plan_feature_unavailable"


def test_offline_rental_starts_at_the_first_persistent_license_and_expires(
    server: APIClient,
    player: APIClient,
    plan: Organization,  # noqa: F811
    s3: Any,  # noqa: F811
    mock_drm: None,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    video = drm_video(plan, s3)
    streaming = session_for(server, player, video).json()
    refused = challenge(bearer(streaming["sessionToken"]), "widevine", offline="1")
    assert refused.status_code == 403
    assert refused.json()["code"] == "offline_not_allowed"

    body = session_for(
        server, player, video, offline={"allowed": True, "rentalSeconds": 7200}
    ).json()
    assert body["drm"]["offline"] == {"allowed": True, "rentalSeconds": 7200}
    client = bearer(body["sessionToken"])
    clock = [time.time()]
    monkeypatch.setattr(drm.time, "time", lambda: clock[0])

    first = json.loads(challenge(client, "widevine", offline="1").content)
    assert first["persistent"] is True
    assert first["rentalSeconds"] == 7200
    assert first["licenseDurationSeconds"] == 7200
    clock[0] += 3600
    later = json.loads(challenge(client, "playready", offline="1").content)
    assert later["licenseDurationSeconds"] == 3600  # the rental does not restart
    assert later["expiresAt"] == first["expiresAt"]
    clock[0] += 3600
    expired = challenge(client, "widevine", offline="1")
    assert expired.status_code == 403
    assert expired.json()["code"] == "rental_expired"


def test_license_policy_streaming_lasts_as_long_as_the_session() -> None:
    policy = drm.license_policy({"exp": 1_000_500}, persistent=False, now=1_000_000)
    assert policy == LicensePolicy(False, 500, drm._at(1_000_500))


def test_policies_carry_offline_and_drop_it_for_non_drm_videos(
    server: APIClient,
    owner_client: APIClient,
    plan: Organization,  # noqa: F811
    s3: Any,  # noqa: F811
    packaged: Any,
) -> None:
    created = owner_client.post(
        "/api/app/policies/",
        {"name": "Downloads", "offline": {"allowed": True, "rentalSeconds": 86400}},
        format="json",
    )
    assert created.json()["code"] == "offline_unavailable"
    with MOCK:
        created = owner_client.post(
            "/api/app/policies/",
            {"name": "Downloads", "offline": {"allowed": True, "rentalSeconds": 86400}},
            format="json",
        )
        assert created.status_code == 201, created.content
        assert created.json()["offline"] == {"allowed": True, "rentalSeconds": 86400}
        policy = Policy.unscoped.get(organization=plan, name="Downloads")
        video = drm_video(plan, s3)
        minted = mint(server, video, policyId=policy.pk)
        assert minted.status_code == 200
        # A video without DRM packages still plays under the same policy, without offline.
        assert mint(server, packaged.video, policyId=policy.pk).status_code == 200
        # The request's own offline rule is strict.
        sent = mint(server, packaged.video, policyId=policy.pk, offline={"allowed": True})
        assert sent.json()["code"] == "offline_unavailable"


# ----------------------------------------------------------------------------- dashboard


def test_fairplay_status_follows_provider_plan_and_certificate(
    owner_client: APIClient, plan: Organization  # noqa: F811
) -> None:
    url = "/api/app/security/fairplay/"
    status = owner_client.get(url).json()
    assert (status["status"], status["available"]) == ("provider_required", False)
    assert status["provider"]["configured"] is False
    with MOCK:
        status = owner_client.get(url).json()
        assert status["status"] == "plan_excluded"  # the trial leaves FairPlay out
        assert status["provider"]["name"] == "mock"
        paid(plan)
        assert owner_client.get(url).json()["status"] == "certificate_required"
        store_certificate(plan)
        status = owner_client.get(url).json()
        assert (status["status"], status["available"]) == ("ready", True)
    with override_settings(DRM_PROVIDER="axinom"):
        status = owner_client.get(url).json()
        assert status["status"] == "provider_required"
        assert status["provider"]["label"] == "Axinom DRM"


# ----------------------------------------------------------------------------- integrity


def test_integrity_verdicts_are_recorded_unverified(
    server: APIClient, player: APIClient, plan: Organization, s3: Any, packaged: Any  # noqa: F811
) -> None:
    body = session_for(server, player, packaged.video, userId="learner-9").json()
    token = body["sessionToken"]
    url = "/v1/playback/integrity"
    verdict = "eyJhbGciOi.integrity-token"
    response = bearer(token).post(
        url, {"platform": "android", "token": verdict, "appId": "com.example.app"}, format="json"
    )
    assert response.status_code == 200, response.content
    assert response.json()["verdict"] == "unverified"
    assert response.json()["provider"] == "play_integrity"
    ios = APIClient().post(
        url, {"sessionToken": token, "platform": "ios", "token": "assertion"}, format="json"
    )
    assert ios.json()["provider"] == "app_attest"
    from apps.analytics.models import SecurityEvent

    events = list(SecurityEvent.objects.filter(reason="app_integrity").order_by("ts"))
    assert len(events) == 2
    assert events[0].user_id == "learner-9"
    assert events[0].blocked is False
    assert "unverified play_integrity" in events[0].detail
    assert verdict not in events[0].detail  # only a hash of the token is kept

    assert (
        APIClient().post(url, {"platform": "android", "token": "x"}, format="json").status_code
        == 401
    )
    bad = bearer(token).post(url, {"platform": "windows", "token": "x"}, format="json")
    assert bad.status_code == 400


@pytest.fixture
def packaged(plan: Organization, s3: Any) -> Any:  # noqa: F811
    """A video on the Encrypted tier (keys we hold), as Phase 5 packages it."""
    with tenant_context(plan):
        video = Video.objects.create(title="Plain", status=VideoStatus.READY, duration=20)
    for package in ("hls", "dash"):
        key = generate_key()
        encrypted, wrapping = wrap(key.key)
        ContentKey.unscoped.create(
            organization=plan,
            video=video,
            version=video.version,
            package=package,
            kid=key.kid,
            encrypted_key=encrypted,
            wrapping=wrapping,
            iv=key.iv,
        )

    class Packaged:
        pass

    result = Packaged()
    result.video = video  # type: ignore[attr-defined]
    return result
