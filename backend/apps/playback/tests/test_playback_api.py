"""The playback flow end to end: OTP API -> session -> manifests and keys; plus dashboard APIs."""

from __future__ import annotations

import base64
from collections.abc import Callable
from typing import Any

import pytest
from django.core.cache import cache
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import Organization, User
from apps.billing.models import Subscription
from apps.core.models import AuditLog
from apps.core.roles import Role
from apps.core.tenancy import tenant_context
from apps.playback import otp
from apps.playback.models import PlayerProfile, QuickEmbed, WatermarkTemplate
from apps.videos.models import Chapter, Subtitle, Video, VideoStatus

from .conftest import Packaged

pytestmark = pytest.mark.django_db
APP = "/api/app/"


def mint(server: APIClient, video: Video, **body: Any) -> dict[str, str]:
    response = server.post(f"/v1/videos/{video.public_id}/otp", body, format="json")
    assert response.status_code == 200, response.content
    return response.json()


def start(player: APIClient, minted: dict[str, str], **extra: Any) -> Any:
    body = {"otp": minted["otp"], "playbackInfo": minted["playbackInfo"], **extra}
    return player.post("/v1/playback/session", body, format="json")


def b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


# ----------------------------------------------------------------------------- OTP API


def test_otp_requires_a_key_with_the_right_level(
    packaged: Packaged, plan: Organization, owner: User
) -> None:
    from apps.developers.services import create_key

    url = f"/v1/videos/{packaged.video.public_id}/otp"
    assert APIClient().post(url, {}, format="json").status_code == 401
    bad = APIClient(HTTP_AUTHORIZATION="Apisecret vsk_nothere_x")
    assert bad.post(url, {}, format="json").status_code == 401
    viewer = create_key(plan, "Read only", "viewer", owner).secret
    response = APIClient(HTTP_AUTHORIZATION=f"Apisecret {viewer}").post(url, {}, format="json")
    assert response.status_code == 403


def test_otp_validates_its_options(server: APIClient, packaged: Packaged) -> None:
    url = f"/v1/videos/{packaged.video.public_id}/otp"
    cases = {
        "policy_unavailable": {"policyId": "p1"},
        "offline_unavailable": {"offline": {"allowed": True}},
        "invalid_watermark": {"annotate": "[{]"},
        "invalid_rules": {"ipGeo": {"allow": ["India"]}},
        "watermark_template_not_found": {"watermarkTemplateId": 999},
        "player_not_found": {"player": "999"},
    }
    for code, body in cases.items():
        response = server.post(url, body, format="json")
        assert response.json()["code"] == code, (code, response.content)
    assert server.post(url, {"ttl": 5}, format="json").status_code == 400


def test_otp_cannot_reach_another_organizations_video(
    server: APIClient, other_org: Organization
) -> None:
    with tenant_context(other_org):
        foreign = Video.objects.create(title="Theirs", status=VideoStatus.READY)
    response = server.post(f"/v1/videos/{foreign.public_id}/otp", {}, format="json")
    assert response.status_code == 404


def test_otp_refuses_videos_still_processing(server: APIClient, plan: Organization) -> None:
    with tenant_context(plan):
        video = Video.objects.create(title="Busy", status=VideoStatus.PROCESSING)
    response = server.post(f"/v1/videos/{video.public_id}/otp", {}, format="json")
    assert response.status_code == 409


# ----------------------------------------------------------------------------- session


def test_session_returns_everything_the_player_needs(
    server: APIClient, player: APIClient, packaged: Packaged
) -> None:
    video = packaged.video
    with tenant_context(video.organization):
        Chapter.objects.create(video=video, start=0, title="Intro")
        Subtitle.objects.create(
            video=video, language="en", label="English", source="manual", is_default=True,
            cues=[{"start": 0, "end": 1, "text": "Hi <b>there</b>"}],
        )  # fmt: skip
        Subtitle.objects.create(video=video, language="fr", label="Off", source="manual",
                                enabled=False)  # fmt: skip
        PlayerProfile.objects.create(name="Default", is_default=True,
                                     options={"primaryColor": "#FF0000"})  # fmt: skip
    minted = mint(
        server,
        video,
        annotate=[{"type": "rtext", "text": "{name} {ip}"}],
        name="Ana",
        whitelisthref="example.com",
    )
    response = start(player, minted, ancestorOrigins=["https://www.example.com"])
    assert response.status_code == 200, response.content
    body = response.json()
    token = body["sessionToken"]
    assert body["video"]["id"] == video.public_id
    assert body["sources"]["mode"] == "proxy"
    assert body["sources"]["hls"].endswith(f"/v1/playback/media/{token}/hls/master.m3u8")
    assert body["sources"]["dash"].endswith(f"/v1/playback/media/{token}/dash/manifest.mpd")
    assert body["sources"]["thumbnails"].endswith("sprites/sprites.vtt")
    assert body["poster"].endswith("posters/poster_1280.jpg")
    assert body["license"]["clearkey"] == "http://testserver/license/v1/clearkey"
    assert [c["language"] for c in body["captions"]] == ["en"]
    assert body["chapters"] == [{"start": 0.0, "title": "Intro"}]
    assert body["watermark"][0]["text"] == "Ana 203.0.113.7"
    assert body["theme"]["primaryColor"] == "#FF0000"
    assert response["Cache-Control"] == "no-store"

    vtt = player.get(body["captions"][0]["url"].replace("http://testserver", ""))
    assert vtt.status_code == 200
    text = vtt.content.decode()
    assert text.startswith("WEBVTT")
    assert "Hi &lt;b&gt;there" in text


@pytest.mark.parametrize(
    ("claims", "extra", "code"),
    [
        ({"whitelisthref": "example.com"}, {"ancestorOrigins": ["https://evil.test"]}, "domain_not_allowed"),
        ({"whitelisthref": "example.com"}, {}, "domain_unknown"),
        ({"ipGeo": {"ips": ["198.51.100.0/24"]}}, {}, "ip_not_allowed"),
        ({"ipGeo": {"allow": ["IN"]}}, {}, "country_unknown"),
    ],
)  # fmt: skip
def test_session_applies_site_rules(
    server: APIClient,
    player: APIClient,
    packaged: Packaged,
    claims: dict[str, Any],
    extra: dict[str, Any],
    code: str,
) -> None:
    response = start(player, mint(server, packaged.video, **claims), **extra)
    assert response.status_code == 403
    assert response.json()["code"] == code


@override_settings(GEOIP_COUNTRY_HEADER="CloudFront-Viewer-Country")
def test_session_reads_country_from_the_configured_header(
    server: APIClient, packaged: Packaged
) -> None:
    minted = mint(server, packaged.video, ipGeo={"block": ["FR"]})
    french = APIClient(HTTP_CLOUDFRONT_VIEWER_COUNTRY="FR", HTTP_USER_AGENT="UA")
    assert start(french, minted).json()["code"] == "country_not_allowed"
    indian = APIClient(HTTP_CLOUDFRONT_VIEWER_COUNTRY="IN", HTTP_USER_AGENT="UA")
    assert start(indian, minted).status_code == 200


def test_otp_is_bound_to_its_first_viewer(
    server: APIClient, player: APIClient, packaged: Packaged
) -> None:
    minted = mint(server, packaged.video)
    assert start(player, minted).status_code == 200
    assert start(player, minted).status_code == 200  # the same viewer reloading
    elsewhere = APIClient(HTTP_USER_AGENT="Other", REMOTE_ADDR="198.51.100.1")
    response = start(elsewhere, minted)
    assert response.status_code == 403
    assert response.json()["code"] == "otp_reused"


def test_session_refuses_bad_tokens_tampering_and_lapsed_plans(
    server: APIClient, player: APIClient, packaged: Packaged, plan: Organization
) -> None:
    minted = mint(server, packaged.video)
    assert start(player, {**minted, "otp": "x" * 43}).json()["code"] == "otp_invalid"
    other = otp.playback_info("someothervideo")
    response = start(player, {**minted, "playbackInfo": other})
    assert response.json()["code"] == "playback_info_invalid"

    Subscription.unscoped.filter(organization=plan).update(expires_at=timezone.now())
    cache.delete(f"plan-ok:{plan.pk}")
    response = start(player, minted)
    assert response.status_code == 403
    assert response.json()["code"] == "plan_inactive"


def test_session_refuses_deleted_videos(
    server: APIClient, player: APIClient, packaged: Packaged
) -> None:
    minted = mint(server, packaged.video)
    Video.unscoped.filter(pk=packaged.video.pk).update(deleted_at=timezone.now())
    assert start(player, minted).json()["code"] == "video_unavailable"


# ----------------------------------------------------------------------------- media and license


@pytest.fixture
def session(server: APIClient, player: APIClient, packaged: Packaged) -> dict[str, Any]:
    response = start(player, mint(server, packaged.video))
    assert response.status_code == 200, response.content
    return dict(response.json())


def test_media_proxy_serves_manifests_and_redirects_segments(
    player: APIClient, session: dict[str, Any], packaged: Packaged
) -> None:
    token = session["sessionToken"]
    base = f"/v1/playback/media/{token}/"
    master = player.get(base + "hls/master.m3u8")
    assert master.status_code == 200
    assert master["Content-Type"] == "application/vnd.apple.mpegurl"
    variant = player.get(base + "hls/720/index.m3u8").content.decode()
    assert f'URI="http://testserver/license/v1/keys/{packaged.hls_kid}?session={token}"' in variant
    segment = player.get(base + "hls/720/seg_00000.ts")
    assert segment.status_code == 302
    assert "seg_00000.ts" in segment["Location"]
    assert "Signature" in segment["Location"]
    assert player.get(base + "dash/manifest.mpd").content == b"<MPD/>"
    assert player.get(base + "hls/missing.m3u8").status_code == 404
    assert player.get(base + "source.mp4").status_code == 404
    assert player.get(base + "hls/%2e%2e/source.mp4").status_code == 404
    assert player.get("/v1/playback/media/" + "x" * 43 + "/hls/master.m3u8").status_code == 401


def test_hls_key_needs_a_live_session_for_that_video(
    player: APIClient, session: dict[str, Any], packaged: Packaged
) -> None:
    token = session["sessionToken"]
    url = f"/license/v1/keys/{packaged.hls_kid}"
    by_query = player.get(f"{url}?session={token}")
    assert by_query.status_code == 200
    assert by_query.content == packaged.hls_key
    assert by_query["Cache-Control"] == "no-store"
    by_header = APIClient(HTTP_AUTHORIZATION=f"Bearer {token}").get(url)
    assert by_header.content == packaged.hls_key
    assert player.get(url).status_code == 401
    assert player.get(f"/license/v1/keys/{'0' * 32}?session={token}").status_code == 403
    assert player.get(f"/license/v1/keys/nothex?session={token}").status_code == 404


def test_clearkey_license(player: APIClient, session: dict[str, Any], packaged: Packaged) -> None:
    client = APIClient(HTTP_AUTHORIZATION=f"Bearer {session['sessionToken']}")
    kid = b64url(bytes.fromhex(packaged.dash_kid))
    response = client.post(
        "/license/v1/clearkey", {"kids": [kid], "type": "temporary"}, format="json"
    )
    assert response.status_code == 200
    assert response.json() == {
        "keys": [{"kty": "oct", "kid": kid, "k": b64url(packaged.dash_key)}],
        "type": "temporary",
    }
    foreign = b64url(bytes(16))
    assert (
        client.post("/license/v1/clearkey", {"kids": [foreign]}, format="json").status_code == 403
    )
    assert client.post("/license/v1/clearkey", {"nope": 1}, format="json").status_code == 400


def test_license_stops_when_the_video_is_deleted(
    player: APIClient, session: dict[str, Any], packaged: Packaged
) -> None:
    Video.unscoped.filter(pk=packaged.video.pk).update(deleted_at=timezone.now())
    cache.delete(f"video-ok:{packaged.video.pk}:{packaged.video.version}")
    url = f"/license/v1/keys/{packaged.hls_kid}?session={session['sessionToken']}"
    assert player.get(url).status_code == 404


# ----------------------------------------------------------------------------- dashboard


def test_quick_embed_create_play_and_revoke(
    owner_client: APIClient, player: APIClient, packaged: Packaged
) -> None:
    url = f"{APP}videos/{packaged.video.public_id}/embeds/"
    response = owner_client.post(
        url, {"label": "Course page", "days": 30, "domains": "school.test"}, format="json"
    )
    assert response.status_code == 201, response.content
    created = response.json()
    assert created["embed"]["domains"] == ["school.test"]
    assert created["player_url"].startswith("http://player.testserver/v1/?otp=")
    minted = {"otp": created["otp"], "playbackInfo": created["playback_info"]}
    origin = {"ancestorOrigins": ["https://school.test"]}
    assert start(player, minted, **origin).status_code == 200
    other_viewer = APIClient(HTTP_USER_AGENT="Other", REMOTE_ADDR="198.51.100.2")
    assert start(other_viewer, minted, **origin).status_code == 200  # static: shareable

    listed = owner_client.get(url).json()
    assert [e["label"] for e in listed] == ["Course page"]
    assert "otp" not in listed[0]
    assert QuickEmbed.unscoped.get().token_hash != created["otp"]
    assert owner_client.delete(f"{APP}embeds/{created['embed']['id']}/").status_code == 204
    assert start(player, minted, **origin).json()["code"] == "otp_invalid"
    assert AuditLog.unscoped.filter(action__in=["embed.created", "embed.revoked"]).count() == 2
    too_long = owner_client.post(url, {"days": 400}, format="json")
    assert too_long.status_code == 400


def test_preview_otp_ignores_site_rules(
    owner_client: APIClient, player: APIClient, packaged: Packaged
) -> None:
    response = owner_client.post(
        f"{APP}videos/{packaged.video.public_id}/preview-otp/",
        {"domains": "elsewhere.test", "watermark": [{"text": "Preview"}]},
        format="json",
    )
    assert response.status_code == 200
    body = response.json()
    started = start(player, {"otp": body["otp"], "playbackInfo": body["playback_info"]})
    assert started.status_code == 200
    assert started.json()["watermark"][0]["text"] == "Preview"


def test_player_profiles(owner_client: APIClient, plan: Organization) -> None:
    url = f"{APP}player-profiles/"
    first = owner_client.post(url, {"name": "Main", "options": {"primaryColor": "#00FF00"}},
                              format="json").json()  # fmt: skip
    assert first["is_default"] is True  # the first profile becomes the default
    assert first["theme"]["primaryColor"] == "#00FF00"
    assert first["theme"]["skipButtons"] is True
    second = owner_client.post(url, {"name": "Alt", "is_default": True}, format="json").json()
    assert [p["name"] for p in owner_client.get(url).json()] == ["Alt", "Main"]
    assert PlayerProfile.unscoped.filter(is_default=True).count() == 1
    bad = owner_client.patch(f"{url}{first['id']}/", {"options": {"primaryColor": "green"}},
                             format="json")  # fmt: skip
    assert bad.status_code == 400
    assert bad.json()["code"] == "invalid_options"
    assert owner_client.delete(f"{url}{second['id']}/").status_code == 409  # the default
    assert owner_client.delete(f"{url}{first['id']}/").status_code == 204
    defaults = owner_client.get(f"{url}defaults/").json()["theme"]
    assert defaults["primaryColor"] == "#14B8A6"


def test_watermark_templates_and_use_from_otp(
    owner_client: APIClient, server: APIClient, player: APIClient, packaged: Packaged
) -> None:
    url = f"{APP}watermark-templates/"
    created = owner_client.post(
        url, {"name": "Email", "layers": [{"text": "{email}", "opacity": 0.4}]}, format="json"
    )
    assert created.status_code == 201
    template_id = created.json()["id"]
    assert owner_client.post(url, {"name": "Empty", "layers": []}, format="json").status_code == 400
    minted = mint(server, packaged.video, watermarkTemplateId=template_id, email="a@b.test")
    assert start(player, minted).json()["watermark"][0]["text"] == "a@b.test"
    assert owner_client.delete(f"{url}{template_id}/").status_code == 204
    assert not WatermarkTemplate.unscoped.exists()


def test_uploader_cannot_change_player_or_watermarks(
    api_client: APIClient, plan: Organization, make_member: Callable[..., User]
) -> None:
    api_client.force_login(make_member(plan, Role.UPLOADER))
    assert api_client.get(f"{APP}player-profiles/").status_code == 200
    assert (
        api_client.post(f"{APP}player-profiles/", {"name": "x"}, format="json").status_code == 403
    )
    response = api_client.post(f"{APP}watermark-templates/", {"name": "x"}, format="json")
    assert response.status_code == 403


def test_chapters_replace(owner_client: APIClient, packaged: Packaged) -> None:
    url = f"{APP}videos/{packaged.video.public_id}/chapters/"
    body = {"chapters": [{"start": 10, "title": "Two"}, {"start": 0, "title": "One"}]}
    response = owner_client.put(url, body, format="json")
    assert response.status_code == 200
    assert [c["title"] for c in response.json()["chapters"]] == ["One", "Two"]
    past_end = {"chapters": [{"start": 99, "title": "Late"}]}
    assert owner_client.put(url, past_end, format="json").status_code == 400
    dup = {"chapters": [{"start": 1, "title": "A"}, {"start": 1, "title": "B"}]}
    assert owner_client.put(url, dup, format="json").status_code == 400
    assert owner_client.put(url, {"chapters": []}, format="json").json() == {"chapters": []}


def test_subtitles_upload_edit_and_default(owner_client: APIClient, packaged: Packaged) -> None:
    from django.core.files.uploadedfile import SimpleUploadedFile

    url = f"{APP}videos/{packaged.video.public_id}/subtitles/"
    srt = b"1\n00:00:01,000 --> 00:00:02,500\nHello\n\n2\n00:00:03,000 --> 00:00:04,000\nWorld\n"
    upload = SimpleUploadedFile("en.srt", srt, content_type="application/x-subrip")
    response = owner_client.post(
        url, {"language": "en", "label": "English", "file": upload}, format="multipart"
    )
    assert response.status_code == 201, response.content
    english = response.json()
    assert english["cue_count"] == 2
    assert english["is_default"] is True
    assert english["source"] == "upload"
    assert english["original_filename"] == "en.srt"

    manual = owner_client.post(
        url,
        {"language": "hi", "label": "Hindi", "cues": [{"start": 0, "end": 1, "text": "Namaste"}]},
        format="json",
    ).json()
    assert manual["is_default"] is False
    dup = owner_client.post(url, {"language": "en", "cues": [{"start": 0, "end": 1, "text": "x"}]},
                            format="json")  # fmt: skip
    assert dup.status_code == 409

    patched = owner_client.patch(f"{url}{manual['id']}/", {"is_default": True}, format="json")
    assert patched.json()["is_default"] is True
    assert not owner_client.get(f"{url}{english['id']}/").json()["is_default"]
    bad = owner_client.patch(f"{url}{manual['id']}/",
                             {"cues": [{"start": 5, "end": 1, "text": "x"}]}, format="json")  # fmt: skip
    assert bad.status_code == 400
    garbage = SimpleUploadedFile("x.srt", b"no captions here")
    assert (
        owner_client.post(url, {"language": "fr", "file": garbage}, format="multipart").status_code
        == 400
    )
    assert owner_client.delete(f"{url}{english['id']}/").status_code == 204
    assert [s["language"] for s in owner_client.get(url).json()] == ["hi"]


def test_generate_captions_needs_the_feature(owner_client: APIClient, packaged: Packaged) -> None:
    url = f"{APP}videos/{packaged.video.public_id}/subtitles/generate/"
    response = owner_client.post(url, {"language": "en"}, format="json")
    assert response.status_code == 409
    assert response.json()["code"] == "captions_unavailable"


@override_settings(CAPTIONS_ENABLED=True)
def test_generate_captions_queues_a_track(
    owner_client: APIClient, packaged: Packaged, monkeypatch: pytest.MonkeyPatch
) -> None:
    queued: list[tuple[int, str]] = []
    monkeypatch.setattr(
        "workers.captions.transcribe.delay", lambda pk, lang: queued.append((pk, lang))
    )
    url = f"{APP}videos/{packaged.video.public_id}/subtitles/generate/"
    with pytest.MonkeyPatch.context() as m:
        m.setattr("django.db.transaction.on_commit", lambda fn: fn())
        response = owner_client.post(url, {"language": "en"}, format="json")
    assert response.status_code == 202
    assert response.json()["status"] == "processing"
    assert queued == [(response.json()["id"], "en")]


def test_dashboard_playback_endpoints_are_tenant_scoped(
    api_client: APIClient, other_org: Organization, packaged: Packaged,
    make_member: Callable[..., User],
) -> None:  # fmt: skip
    api_client.force_login(make_member(other_org, Role.OWNER))
    video_id = packaged.video.public_id
    for path in ("chapters/", "subtitles/", "embeds/"):
        assert api_client.get(f"{APP}videos/{video_id}/{path}").status_code == 404
