"""The playback flow over HTTP: OTP, session, manifests, keys and captions."""

from __future__ import annotations

import base64
import os
import subprocess
import sys
from collections.abc import Callable, Iterator
from typing import Any
from urllib.parse import parse_qs, urlsplit

import pytest
from django.conf import settings
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import Organization, User
from apps.billing.services import start_trial
from apps.core.roles import Role
from apps.developers.services import create_key, revoke_key
from apps.license.keys import generate_key, wrap
from apps.license.models import ContentKey
from apps.playback import delivery, otp
from apps.playback.models import QuickEmbed
from apps.videos import services as videos
from apps.videos import storage
from apps.videos.models import Subtitle, Video, VideoStatus
from apps.videos.tests.conftest import s3  # noqa: F401  (fixture)

pytestmark = pytest.mark.django_db

PLAYER = "http://localhost:5174"
SESSION_URL = "/v1/playback/session"


@pytest.fixture(autouse=True)
def _clear_cache() -> Iterator[None]:
    cache.clear()
    yield
    cache.clear()


def make_video(org: Organization, title: str = "Lesson") -> tuple[Video, dict[str, bytes]]:
    video = Video.unscoped.create(
        organization=org, title=title, status=VideoStatus.READY, duration=20, width=640, height=360
    )
    secrets = {}
    for package in ("hls", "dash"):
        key = generate_key()
        encrypted, wrapping = wrap(key.key)
        ContentKey.unscoped.create(
            organization=org,
            video=video,
            version=1,
            package=package,
            kid=key.kid,
            encrypted_key=encrypted,
            wrapping=wrapping,
            iv=key.iv,
        )
        secrets[key.kid] = key.key
    return video, secrets


@pytest.fixture
def ready(org: Organization) -> Video:
    start_trial(org)
    return make_video(org)[0]


@pytest.fixture
def secret(org: Organization) -> str:
    return create_key(org, "Server", "otpCreator", None).secret


def mint(client: Client, secret: str, video: Video, **body: Any) -> Any:
    return client.post(
        f"/v1/videos/{video.public_id}/otp",
        body,
        content_type="application/json",
        HTTP_AUTHORIZATION=f"Apisecret {secret}",
    )


def play(client: Client, grant: dict[str, str], **extra: Any) -> Any:
    body = {"otp": grant["otp"], "playbackInfo": grant["playbackInfo"], **extra.pop("body", {})}
    return client.post(SESSION_URL, body, content_type="application/json", **extra)


# ----------------------------------------------------------------------------- OTP


def test_otp_needs_a_live_key_of_the_right_level(
    client: Client, org: Organization, ready: Video, secret: str
) -> None:
    assert mint(client, secret, ready).status_code == 200
    assert mint(client, "vsk_nope_nope", ready).status_code == 401
    assert client.post(f"/v1/videos/{ready.public_id}/otp").status_code == 401
    viewer = create_key(org, "Read only", "viewer", None)
    assert mint(client, viewer.secret, ready).status_code == 403
    revoked = create_key(org, "Old", "editor", None)
    revoke_key(revoked.key, None)
    assert mint(client, revoked.secret, ready).status_code == 401
    Organization.objects.filter(pk=org.pk).update(is_active=False)
    assert mint(client, secret, ready).status_code == 401


def test_otp_only_for_own_ready_videos(
    client: Client, org: Organization, other_org: Organization, ready: Video, secret: str
) -> None:
    foreign, _ = make_video(other_org)
    assert mint(client, secret, foreign).status_code == 404
    Video.unscoped.filter(pk=ready.pk).update(status=VideoStatus.PROCESSING)
    response = mint(client, secret, ready)
    assert response.status_code == 409
    assert response.json()["code"] == "video_not_ready"


def test_otp_rejects_bad_rules(client: Client, ready: Video, secret: str) -> None:
    assert mint(client, secret, ready, whitelisthref="not a host").json()["code"] == "invalid_rules"
    assert mint(client, secret, ready, annotate="{").json()["code"] == "invalid_watermark"
    assert mint(client, secret, ready, ttl=1).json()["code"] == "invalid"


# ----------------------------------------------------------------------------- session


def test_session_returns_sources_and_a_named_watermark(
    client: Client, ready: Video, secret: str
) -> None:
    grant = mint(
        client,
        secret,
        ready,
        email="ada@example.com",
        annotate=[{"type": "rtext", "text": "{email}"}],
    ).json()
    response = play(client, grant)
    assert response.status_code == 201
    body = response.json()
    assert body["video"]["id"] == ready.public_id
    assert body["watermark"][0]["text"] == "ada@example.com"
    assert body["sources"]["dash"].endswith(f"/{body['sessionToken']}/dash/manifest.mpd")
    assert response["Cache-Control"] == "private, no-store"


def test_otp_is_bound_to_its_first_viewer(client: Client, ready: Video, secret: str) -> None:
    grant = mint(client, secret, ready).json()
    assert play(client, grant, HTTP_USER_AGENT="A").status_code == 201
    assert play(client, grant, HTTP_USER_AGENT="A").status_code == 201  # a page reload
    refused = play(client, grant, HTTP_USER_AGENT="B")
    assert refused.status_code == 403
    assert refused.json()["code"] == "otp_reused"


def test_tampered_or_mismatched_playback_info_is_refused(
    client: Client, org: Organization, ready: Video, secret: str
) -> None:
    grant = mint(client, secret, ready).json()
    other, _ = make_video(org)
    for info in (grant["playbackInfo"] + "x", otp.playback_info(other.public_id)):
        response = play(client, {**grant, "playbackInfo": info})
        assert response.json()["code"] == "playback_info_invalid"
    assert play(client, {**grant, "otp": "z" * 40}).json()["code"] == "otp_invalid"


def test_domain_rule_uses_the_embedding_page(client: Client, ready: Video, secret: str) -> None:
    grant = mint(client, secret, ready, whitelisthref="school.example").json()
    assert play(client, grant).json()["code"] == "domain_unknown"
    bad = play(client, grant, body={"ancestorOrigins": ["https://evil.example"]})
    assert bad.json()["code"] == "domain_not_allowed"
    good = play(client, grant, body={"ancestorOrigins": ["https://www.school.example"]})
    assert good.status_code == 201


@override_settings(GEOIP_COUNTRY_HEADER="CF-IPCountry")
def test_country_rule_reads_the_cdn_header(client: Client, ready: Video, secret: str) -> None:
    grant = mint(client, secret, ready, ipGeo={"allow": ["IN"]}).json()
    assert play(client, grant).json()["code"] == "country_unknown"
    assert play(client, grant, HTTP_CF_IPCOUNTRY="US").json()["code"] == "country_not_allowed"
    assert play(client, grant, HTTP_CF_IPCOUNTRY="IN").status_code == 201


def test_embeds_follow_swapped_ids(
    client: Client, org: Organization, owner: User, ready: Video, secret: str
) -> None:
    grant = mint(client, secret, ready).json()
    other, _ = make_video(org, title="New cut")
    videos.swap_ids(ready, other, owner)
    body = play(client, grant).json()
    assert body["video"]["title"] == "New cut"


def test_only_the_player_origin_gets_cors(client: Client, ready: Video, secret: str) -> None:
    grant = mint(client, secret, ready).json()
    assert play(client, grant, HTTP_ORIGIN=PLAYER)["Access-Control-Allow-Origin"] == PLAYER
    assert "Access-Control-Allow-Origin" not in play(client, grant, HTTP_ORIGIN="https://x.example")
    me = client.get("/api/app/me/", HTTP_ORIGIN=PLAYER)
    assert "Access-Control-Allow-Origin" not in me


# ----------------------------------------------------------------------------- media


def test_manifests_are_proxied_and_segments_redirect(
    client: Client,
    ready: Video,
    secret: str,
    s3: Any,  # noqa: F811
) -> None:
    prefix = storage.video_prefix(ready)
    key_line = f'#EXT-X-KEY:METHOD=AES-128,URI="{settings.LICENSE_URL}/v1/keys/abc",IV=0x0\n'
    s3.put_object(Bucket="test-media", Key=f"{prefix}hls/360p/index.m3u8", Body=key_line.encode())
    token = play(client, mint(client, secret, ready).json()).json()["sessionToken"]
    base = f"/v1/playback/media/{token}"

    playlist = client.get(f"{base}/hls/360p/index.m3u8")
    assert f"/v1/keys/abc?session={token}" in playlist.content.decode()
    segment = client.get(f"{base}/hls/360p/seg_00000.ts")
    assert segment.status_code == 302
    assert f"{prefix}hls/360p/seg_00000.ts" in segment["Location"]
    assert client.get(f"{base}/dash/missing.mpd").status_code == 404
    for path in ("source.mp4", "hls/../../v2/hls/x.ts", "keys/hls.key"):
        assert client.get(f"{base}/{path}").status_code == 404
    assert client.get("/v1/playback/media/" + "x" * 43 + "/hls/master.m3u8").status_code == 401


def test_trashed_video_stops_playing(client: Client, ready: Video, secret: str) -> None:
    token = play(client, mint(client, secret, ready).json()).json()["sessionToken"]
    Video.unscoped.filter(pk=ready.pk).update(deleted_at=timezone.now())
    cache.delete(f"video-ok:{ready.pk}:1")
    assert client.get(f"/v1/playback/media/{token}/hls/360p/seg_0.ts").status_code == 404


def test_cdn_mode_sends_hls_through_the_api(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(delivery, "mode", lambda: "cdn")
    monkeypatch.setattr(delivery, "cdn_query", lambda prefix, expires_at: "Signature=s")
    with override_settings(CDN_BASE_URL="https://cdn.example"):
        sources = delivery.sources("tok", "p/", {"hls", "dash"}, timezone.now())
        assert sources["dash"] == "https://cdn.example/p/dash/manifest.mpd"
        assert sources["hls"].endswith("/v1/playback/media/tok/hls/master.m3u8")
        redirect = delivery.redirect_url("p/", "hls/a.ts")
        assert redirect == "https://cdn.example/p/hls/a.ts?Signature=s"


def test_captions_belong_to_the_session_video(
    client: Client, org: Organization, ready: Video, secret: str
) -> None:
    other, _ = make_video(org)
    cues = [{"start": 0, "end": 2, "text": "Hello <b>"}]
    mine, foreign = (
        Subtitle.unscoped.create(
            organization=org, video=v, language="en", label="English", source="upload", cues=cues
        )
        for v in (ready, other)
    )
    body = play(client, mint(client, secret, ready).json()).json()
    base = f"/v1/playback/captions/{body['sessionToken']}"
    assert [c["id"] for c in body["captions"]] == [mine.pk]
    response = client.get(f"{base}/{mine.pk}.vtt")
    assert response.content.decode().startswith("WEBVTT")
    assert "&lt;b&gt;" in response.content.decode()
    assert client.get(f"{base}/{foreign.pk}.vtt").status_code == 404


# ----------------------------------------------------------------------------- license


def test_license_releases_only_the_session_keys(
    client: Client, org: Organization, secret: str
) -> None:
    start_trial(org)
    video, secrets = make_video(org)
    _, foreign = make_video(org)
    token = play(client, mint(client, secret, video).json()).json()["sessionToken"]

    def b64(data: bytes) -> str:
        return base64.urlsafe_b64encode(data).rstrip(b"=").decode()

    def clearkey(kid: str, auth: str) -> Any:
        return client.post(
            "/v1/clearkey",
            {"kids": [b64(bytes.fromhex(kid))]},
            content_type="application/json",
            HTTP_AUTHORIZATION=f"Bearer {auth}",
        )

    with override_settings(ROOT_URLCONF="config.urls_license"):
        for kid, key in secrets.items():
            assert client.get(f"/v1/keys/{kid}?session={token}").content == key
            assert clearkey(kid, token).json()["keys"][0]["k"] == b64(key)
            assert client.get(f"/v1/keys/{kid}").status_code == 401
        other = next(iter(foreign))
        assert client.get(f"/v1/keys/{other}?session={token}").status_code == 403
        assert clearkey(other, token).status_code == 403


def test_license_settings_start() -> None:
    """The service has its own app list and middleware, so boot it the way it is deployed."""
    env = {
        **os.environ,
        "DJANGO_SETTINGS_MODULE": "config.settings.license",
        "LICENSE_BASE_SETTINGS": "dev",
        "DATABASE_URL": "sqlite:///:memory:",
    }
    result = subprocess.run(
        [sys.executable, "-c", "import config.asgi_license"],
        cwd=settings.BASE_DIR,
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )
    assert result.returncode == 0, result.stderr[-2000:]


# ----------------------------------------------------------------------------- dashboard


def test_preview_link_plays(
    owner_client: APIClient, client: Client, ready: Video, make_member: Callable[..., User]
) -> None:
    url = f"/api/app/videos/{ready.public_id}/preview/"
    link = owner_client.post(url).json()
    assert link["player_url"].startswith(f"{settings.PLAYER_URL}/")
    grant = {"otp": link["otp"], "playbackInfo": link["playback_info"]}
    assert play(client, grant).status_code == 201

    billing = APIClient()
    billing.force_login(make_member(ready.organization, Role.BILLING))
    assert billing.post(url).status_code == 403


def test_api_keys_from_the_dashboard(owner_client: APIClient, client: Client, ready: Video) -> None:
    created = owner_client.post(
        "/api/app/developers/keys/", {"name": "Server", "level": "otpCreator"}, format="json"
    )
    assert created.status_code == 201
    assert mint(client, created.json()["secret"], ready).status_code == 200
    listed = owner_client.get("/api/app/developers/keys/").json()
    assert "secret" not in listed[0]
    pk = listed[0]["id"]
    assert owner_client.delete(f"/api/app/developers/keys/{pk}/").status_code == 204
    assert mint(client, created.json()["secret"], ready).status_code == 401


# ----------------------------------------------------------------------------- embed links


def embeds_url(video: Video) -> str:
    return f"/api/app/videos/{video.public_id}/embeds/"


def grant_from(player_url: str) -> dict[str, str]:
    query = parse_qs(urlsplit(player_url).query)
    return {"otp": query["otp"][0], "playbackInfo": query["playbackInfo"][0]}


def test_embed_link_plays_for_everyone_until_revoked(
    owner_client: APIClient, client: Client, ready: Video
) -> None:
    created = owner_client.post(
        embeds_url(ready),
        {"label": "Course page", "domains": "school.example", "watermark": "Demo {ip}"},
        format="json",
    )
    assert created.status_code == 201
    grant = grant_from(created.json()["player_url"])
    on_site = {"body": {"ancestorOrigins": ["https://school.example"]}}
    first = play(client, grant, HTTP_USER_AGENT="A", **on_site)
    assert first.json()["watermark"][0]["text"] == "Demo 127.0.0.1"
    assert play(client, grant, HTTP_USER_AGENT="B", **on_site).status_code == 201
    elsewhere = play(client, grant, body={"ancestorOrigins": ["https://evil.example"]})
    assert elsewhere.json()["code"] == "domain_not_allowed"

    listed = owner_client.get(embeds_url(ready))
    row = listed.json()[0]
    assert (row["label"], row["domains"], row["watermark"]) == (
        "Course page",
        ["school.example"],
        "Demo {ip}",
    )
    assert grant["otp"] not in listed.content.decode()

    assert owner_client.delete(f"{embeds_url(ready)}{row['id']}/").status_code == 204
    assert owner_client.get(embeds_url(ready)).json() == []
    assert play(client, grant, **on_site).json()["code"] == "otp_invalid"


def test_embed_link_input_and_expiry(owner_client: APIClient, client: Client, ready: Video) -> None:
    for body in ({"days": 0}, {"days": 366}, {"domains": "not a host"}):
        assert owner_client.post(embeds_url(ready), body, format="json").status_code == 400
    grant = grant_from(owner_client.post(embeds_url(ready), {}, format="json").json()["player_url"])
    assert play(client, grant).status_code == 201
    QuickEmbed.unscoped.update(expires_at=timezone.now())
    assert play(client, grant).status_code == 401
    assert owner_client.get(embeds_url(ready)).json() == []


def test_embed_links_need_edit_rights_and_the_right_video(
    owner_client: APIClient,
    other_org: Organization,
    ready: Video,
    make_member: Callable[..., User],
) -> None:
    foreign, _ = make_video(other_org)
    assert owner_client.get(embeds_url(foreign)).status_code == 404
    pk = owner_client.post(embeds_url(ready), {}, format="json").json()["embed"]["id"]
    second, _ = make_video(ready.organization)
    assert owner_client.delete(f"{embeds_url(second)}{pk}/").status_code == 404

    analyst = APIClient()
    analyst.force_login(make_member(ready.organization, Role.ANALYST))
    assert analyst.post(embeds_url(ready), {}, format="json").status_code == 403


def test_embed_links_move_with_swapped_ids(
    owner_client: APIClient, org: Organization, owner: User, ready: Video
) -> None:
    other, _ = make_video(org)
    first_id, second_id = ready.public_id, other.public_id
    for video, label in ((ready, "one"), (other, "two")):
        owner_client.post(embeds_url(video), {"label": label}, format="json")
    videos.swap_ids(ready, other, owner)
    for public_id, label in ((first_id, "one"), (second_id, "two")):
        rows = owner_client.get(f"/api/app/videos/{public_id}/embeds/").json()
        assert [r["label"] for r in rows] == [label]


# ----------------------------------------------------------------------------- chapters, captions


def test_chapters_are_replaced_in_order_and_reach_the_player(
    owner_client: APIClient, client: Client, ready: Video, secret: str
) -> None:
    url = f"/api/app/videos/{ready.public_id}/chapters/"

    def put(*items: tuple[float, str]) -> Any:
        body = {"chapters": [{"start": s, "title": t} for s, t in items]}
        return owner_client.put(url, body, format="json")

    assert [c["title"] for c in put((10, "Two"), (0, "One")).json()["chapters"]] == ["One", "Two"]
    assert put((99, "Late")).status_code == 400
    assert put((1, "A"), (1, "B")).status_code == 400
    # A refused save leaves the old list alone.
    expected = [{"start": 0.0, "title": "One"}, {"start": 10.0, "title": "Two"}]
    assert owner_client.get(url).json() == {"chapters": expected}
    assert play(client, mint(client, secret, ready).json()).json()["chapters"] == expected
    assert put().json() == {"chapters": []}


def test_captions_upload_edit_default_and_delete(owner_client: APIClient, ready: Video) -> None:
    url = f"/api/app/videos/{ready.public_id}/subtitles/"
    srt = b"1\n00:00:01,000 --> 00:00:02,500\nHello\n\n2\n00:00:03,000 --> 00:00:04,000\nWorld\n"

    def upload(language: str, data: bytes) -> Any:
        body = {"language": language, "file": SimpleUploadedFile("en.srt", data)}
        return owner_client.post(url, body, format="multipart")

    english = upload("en", srt).json()
    assert (english["cue_count"], english["is_default"], english["source"]) == (2, True, "upload")
    assert upload("en", srt).status_code == 409
    assert upload("fr", b"no captions here").status_code == 400
    assert upload("fr", b"x" * (2 * 1024 * 1024 + 1)).json()["code"] == "file_too_large"
    assert owner_client.post(url, {"language": "fr"}, format="json").status_code == 400

    cues = [{"start": 0, "end": 1, "text": "Namaste"}]
    hindi = owner_client.post(url, {"language": "hi", "cues": cues}, format="json").json()
    assert hindi["is_default"] is False
    one = f"{url}{hindi['id']}/"
    assert owner_client.patch(one, {"is_default": True}, format="json").json()["is_default"]
    assert not owner_client.get(f"{url}{english['id']}/").json()["is_default"]
    backwards = {"cues": [{"start": 5, "end": 1, "text": "x"}]}
    assert owner_client.patch(one, backwards, format="json").status_code == 400
    assert owner_client.delete(f"{url}{english['id']}/").status_code == 204
    assert [t["language"] for t in owner_client.get(url).json()] == ["hi"]


def test_viewers_do_not_see_empty_or_hidden_captions(
    owner_client: APIClient, client: Client, ready: Video, secret: str
) -> None:
    url = f"/api/app/videos/{ready.public_id}/subtitles/"
    track = owner_client.post(url, {"language": "en", "cues": []}, format="json").json()

    def shown() -> int:
        return len(play(client, mint(client, secret, ready).json()).json()["captions"])

    assert shown() == 0
    one = f"{url}{track['id']}/"
    cues = [{"start": 0, "end": 1, "text": "Hi"}]
    owner_client.patch(one, {"cues": cues}, format="json")
    assert shown() == 1
    owner_client.patch(one, {"enabled": False}, format="json")
    assert shown() == 0


def test_chapters_and_captions_permissions(
    owner_client: APIClient,
    other_org: Organization,
    ready: Video,
    make_member: Callable[..., User],
) -> None:
    foreign, _ = make_video(other_org)
    analyst = APIClient()
    analyst.force_login(make_member(ready.organization, Role.ANALYST))
    for path in ("chapters", "subtitles"):
        assert owner_client.get(f"/api/app/videos/{foreign.public_id}/{path}/").status_code == 404
        assert analyst.get(f"/api/app/videos/{ready.public_id}/{path}/").status_code == 200
    base = f"/api/app/videos/{ready.public_id}"
    assert analyst.put(f"{base}/chapters/", {"chapters": []}, format="json").status_code == 403
    body = {"language": "en", "cues": []}
    assert analyst.post(f"{base}/subtitles/", body, format="json").status_code == 403


# ----------------------------------------------------------------------------- registered websites

SITES_URL = "/api/app/security/sites/"


def on(page: str) -> dict[str, Any]:
    return {"body": {"ancestorOrigins": [page]}}


def test_registered_websites_cover_every_link(
    owner_client: APIClient, client: Client, ready: Video, secret: str
) -> None:
    url = owner_client.post(embeds_url(ready), {}, format="json").json()["player_url"]
    shared = grant_from(url)
    assert owner_client.get(SITES_URL).json() == {"domains": []}
    assert play(client, shared, **on("https://anywhere.example")).status_code == 201

    saved = owner_client.put(
        SITES_URL, {"domains": ["https://School.example/courses", "*.lms.example"]}, format="json"
    )
    assert saved.json() == {"domains": ["*.lms.example", "school.example"]}
    # The link was shared before the list existed.
    refused = play(client, shared, **on("https://anywhere.example"))
    assert refused.status_code == 403
    assert refused.json()["code"] == "site_not_registered"
    assert play(client, shared).json()["code"] == "site_unknown"
    assert play(client, shared, **on("https://www.school.example")).status_code == 201
    assert play(client, shared, **on("https://a.lms.example")).status_code == 201

    # Server-made links are held to it as well, on top of their own list.
    grant = mint(client, secret, ready, whitelisthref="a.lms.example, evil.example").json()
    assert play(client, grant, **on("https://evil.example")).status_code == 403
    assert play(client, grant, **on("https://school.example")).json()["code"] == (
        "domain_not_allowed"
    )
    assert play(client, grant, **on("https://a.lms.example")).status_code == 201

    preview = owner_client.post(f"/api/app/videos/{ready.public_id}/preview/").json()
    assert play(client, grant_from(preview["player_url"])).status_code == 201


def test_embed_codes_only_name_registered_websites(owner_client: APIClient, ready: Video) -> None:
    owner_client.put(SITES_URL, {"domains": ["school.example", "*.lms.example"]}, format="json")

    def create(domains: str) -> Any:
        return owner_client.post(embeds_url(ready), {"domains": domains}, format="json")

    refused = create("school.example, other.example")
    assert refused.status_code == 400
    assert refused.json()["code"] == "site_not_registered"
    assert "other.example" in refused.json()["message"]
    assert create("*.example").status_code == 400
    assert create("*.school.example").status_code == 400
    for fine in ("", "www.school.example", "a.lms.example", "*.eu.lms.example"):
        assert create(fine).status_code == 201, fine


def test_registered_websites_permissions_and_input(
    owner_client: APIClient,
    make_member: Callable[..., User],
    org: Organization,
    other_org: Organization,
) -> None:
    bad = owner_client.put(SITES_URL, {"domains": ["not a site"]}, format="json")
    assert (bad.status_code, bad.json()["code"]) == (400, "invalid_rules")
    owner_client.put(SITES_URL, {"domains": ["school.example"]}, format="json")
    uploader, stranger = APIClient(), APIClient()
    uploader.force_login(make_member(org, Role.UPLOADER))
    stranger.force_login(make_member(other_org, Role.OWNER))
    assert uploader.get(SITES_URL).json() == {"domains": ["school.example"]}
    assert uploader.put(SITES_URL, {"domains": []}, format="json").status_code == 403
    assert stranger.get(SITES_URL).json() == {"domains": []}


# ----------------------------------------------------------------------------- default watermark


def test_viewer_links_are_watermarked_unless_told_otherwise(
    client: Client, ready: Video, secret: str
) -> None:
    def shown(**body: Any) -> list[str]:
        started = play(client, mint(client, secret, ready, **body).json())
        return [layer["text"] for layer in started.json()["watermark"]]

    assert shown(email="ada@example.com", name="Ada") == ["ada@example.com"]
    assert shown(name="Ada", userId="42") == ["Ada"]
    assert shown(userId="42") == ["42"]
    assert shown() == []
    assert shown(email="ada@example.com", annotate=[]) == []
    assert shown(email="ada@example.com", annotate=[{"type": "text", "text": "Hi"}]) == ["Hi"]
