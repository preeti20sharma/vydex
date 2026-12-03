"""Pure logic: site rules, watermark layers, player themes, OTP tokens, delivery paths."""

from __future__ import annotations

import time
from datetime import timedelta

import pytest
from django.core.cache import cache
from django.utils import timezone

from apps.playback import delivery, otp, rules, theme, watermark

# ----------------------------------------------------------------------------- rules


def test_parse_domains_normalizes_and_rejects_junk() -> None:
    assert rules.parse_domains("Example.com, https://www.b.com/path, *.c.io") == [
        "*.c.io",
        "example.com",
        "www.b.com",
    ]
    assert rules.parse_domains(["localhost:3000"]) == ["localhost:3000"]
    assert rules.parse_domains("") == []
    with pytest.raises(rules.RuleError):
        rules.parse_domains("not a domain!")


@pytest.mark.parametrize(
    ("host", "allowed"),
    [
        ("example.com", True),
        ("www.example.com", True),
        ("cdn.example.com", False),
        ("evil-example.com", False),
        ("a.sub.io", True),
        ("sub.io", False),
        ("localhost:3000", True),
        ("localhost:4000", False),
    ],
)
def test_host_allowed(host: str, allowed: bool) -> None:
    assert rules.host_allowed(host, ["example.com", "*.sub.io", "localhost:3000"]) is allowed


def test_embedding_host_prefers_ancestor_origin() -> None:
    assert rules.embedding_host(["https://a.com"], "https://b.com/page") == "a.com"
    assert rules.embedding_host([], "https://b.com/page") == "b.com"
    assert rules.embedding_host([], "") is None


def test_ip_geo_rules() -> None:
    geo = rules.parse_ip_geo({"allow": ["in", "US"], "except": ["10.0.0.0/8"]})
    assert geo == {"allow": ["IN", "US"], "except": ["10.0.0.0/8"]}
    check = lambda ip, country: rules.check(  # noqa: E731
        domains=[], ip_geo=geo, host=None, ip=ip, country=country
    )
    assert check("1.2.3.4", "IN") is None
    assert check("1.2.3.4", "FR").code == "country_not_allowed"  # type: ignore[union-attr]
    assert check("1.2.3.4", None).code == "country_unknown"  # type: ignore[union-attr]
    assert check("10.1.2.3", "FR") is None  # except list skips the country check
    only = rules.parse_ip_geo({"ips": ["198.51.100.0/24"]})
    assert rules.check(domains=[], ip_geo=only, host=None, ip="198.51.100.9", country=None) is None
    refused = rules.check(domains=[], ip_geo=only, host=None, ip="8.8.8.8", country=None)
    assert refused
    assert refused.code == "ip_not_allowed"
    with pytest.raises(rules.RuleError):
        rules.parse_ip_geo({"allow": ["India"]})
    with pytest.raises(rules.RuleError):
        rules.parse_ip_geo({"nope": []})


def test_domain_rule_without_host_fails_closed() -> None:
    refusal = rules.check(domains=["a.com"], ip_geo={}, host=None, ip=None, country=None)
    assert refusal
    assert refusal.code == "domain_unknown"


# ----------------------------------------------------------------------------- watermark


def test_watermark_accepts_annotate_format() -> None:
    layers = watermark.parse(
        '[{"type":"rtext","text":"{name}","alpha":"0.60","color":"0xFF0000","size":"15",'
        '"interval":"5000","skip":"200"},{"type":"text","text":"Static","x":"0.1","y":"0.9"}]'
    )
    assert layers[0] == {
        "type": "moving",
        "text": "{name}",
        "color": "#FF0000",
        "opacity": 0.6,
        "size": 15,
        "interval": 5000,
        "skip": 200,
    }
    assert layers[1]["type"] == "static"
    assert layers[1]["x"] == 0.1
    assert layers[1]["y"] == 0.9


@pytest.mark.parametrize(
    "value",
    [
        "{not json",
        [{"text": ""}],
        [{"text": "a", "color": "red"}],
        [{"text": "a", "opacity": 2}],
        [{"text": "a", "type": "image"}],
        [{"text": "a"}] * 6,
    ],
)
def test_watermark_rejects_bad_layers(value: object) -> None:
    with pytest.raises(watermark.WatermarkError):
        watermark.parse(value)


def test_watermark_resolves_variables() -> None:
    layers = watermark.parse([{"text": "{name} <{email}> {userId} {ip}"}, {"text": "{email}"}])
    out = watermark.resolve(layers, {"name": "Ana", "email": "", "userId": "u1", "ip": "1.2.3.4"})
    assert out[0]["text"] == "Ana <> u1 1.2.3.4"
    assert len(out) == 1  # a layer that resolves to nothing is dropped
    dated = watermark.resolve(watermark.parse([{"text": "{date}"}]), {})
    assert dated[0]["text"] == timezone.now().strftime("%Y-%m-%d")


# ----------------------------------------------------------------------------- theme


def test_theme_normalize_fills_defaults_and_drops_bad_values() -> None:
    clean = theme.normalize(
        {
            "primaryColor": "#ff0000",
            "speeds": [2, 1, 9],
            "logoUrl": "http://insecure.example/logo.png",
            "captionSize": "huge",
            "endScreen": {"enabled": True, "buttonUrl": "https://x.com"},
            "unknown": 1,
        }
    )
    assert clean["primaryColor"] == "#FF0000"
    assert clean["speeds"] == [1.0, 2.0]
    assert clean["logoUrl"] == ""
    assert clean["captionSize"] == "medium"
    assert clean["endScreen"]["buttonUrl"] == "https://x.com"
    assert "unknown" not in clean
    assert set(clean) == set(theme.DEFAULT_THEME)


def test_theme_problems_reports_each_bad_key() -> None:
    assert theme.problems({"primaryColor": "#00ff00", "skipSeconds": 15}) == {}
    found = theme.problems({"primaryColor": "green", "nope": True, "speeds": [3, 7]})
    assert set(found) == {"primaryColor", "nope", "speeds"}


# ----------------------------------------------------------------------------- otp


def test_playback_info_round_trip_and_tamper() -> None:
    info = otp.playback_info("abc123")
    assert otp.read_playback_info(info) == "abc123"
    _payload, signature = info.split(".")
    forged = otp.playback_info("other")
    assert otp.read_playback_info(f"{forged.split('.')[0]}.{signature}") is None
    assert otp.read_playback_info("garbage") is None


@pytest.mark.django_db
def test_dynamic_otp_lookup_expiry_and_binding() -> None:
    cache.clear()
    token = otp.issue({"vid": "v"}, ttl=60)
    claims = otp.lookup(token)
    assert claims
    assert claims["vid"] == "v"
    assert claims["static"] is False
    assert otp.lookup("x" * 43) is None
    assert otp.bind(claims, "1.1.1.1", "UA")
    assert otp.bind(claims, "1.1.1.1", "UA")  # same viewer may reload
    assert not otp.bind(claims, "2.2.2.2", "UA")
    assert not otp.bind(claims, "1.1.1.1", "Other browser")
    expired = otp.issue({"vid": "v"}, ttl=60)
    stored = cache.get(f"otp:{otp.token_hash(expired)}")
    cache.set(f"otp:{otp.token_hash(expired)}", {**stored, "exp": time.time() - 1})
    assert otp.lookup(expired) is None


def test_issue_static_does_not_mutate_claims() -> None:
    claims = {"vid": "v"}
    token, digest, stored = otp.issue_static(claims, timezone.now() + timedelta(days=1))
    assert claims == {"vid": "v"}
    assert stored["static"] is True
    assert digest == otp.token_hash(token)


# ----------------------------------------------------------------------------- delivery


@pytest.mark.parametrize(
    ("path", "ok"),
    [
        ("hls/master.m3u8", True),
        ("dash/1080/1.m4s", True),
        ("sprites/sprites.vtt", True),
        ("source.mp4", False),
        ("hls/../source.mp4", False),
        ("/hls/master.m3u8", False),
        ("hls//x", False),
        ("keys/secret", False),
    ],
)
def test_safe_path(path: str, ok: bool) -> None:
    assert delivery.safe_path(path) is ok


def test_rewrite_hls_only_touches_our_key_uris(settings: object) -> None:
    text = (
        "#EXTM3U\n"
        '#EXT-X-KEY:METHOD=AES-128,URI="http://testserver/license/v1/keys/abc",IV=0x01\n'
        '#EXT-X-MAP:URI="init.mp4"\n'
        '#EXT-X-KEY:METHOD=AES-128,URI="https://elsewhere/k"\n'
        "seg.ts\n"
    )
    out = delivery.rewrite_hls(text, "tok")
    assert 'URI="http://testserver/license/v1/keys/abc?session=tok"' in out
    assert 'URI="init.mp4"' in out
    assert 'URI="https://elsewhere/k"' in out
    assert out.endswith("seg.ts\n")
