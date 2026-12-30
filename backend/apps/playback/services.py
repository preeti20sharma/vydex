"""Playback services shared by the public OTP API and the dashboard.

Every OTP, whether minted by a customer's server, a Quick embed link or a dashboard preview, is
built by ``build_claims`` so the three paths apply the same validation.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import timedelta
from typing import Any
from urllib.parse import urlencode

from django.conf import settings
from django.db import IntegrityError, transaction
from django.http import HttpRequest
from django.utils import timezone

from apps.accounts.models import Organization, User
from apps.core import audit
from apps.core.exceptions import ServiceError
from apps.videos import captions
from apps.videos.models import Chapter, Subtitle, Video, VideoStatus

from . import otp, rules, theme, watermark
from .models import PlaybackSettings, PlayerProfile, QuickEmbed, WatermarkTemplate

MAX_PROFILES = 50
MAX_TEMPLATES = 100
MAX_QUICK_EMBEDS_PER_VIDEO = 50
PREVIEW_TTL = 10 * 60


def bad(code: str, message: str, status: int = 400) -> ServiceError:
    return ServiceError(code, message, status)


# ----------------------------------------------------------------------------- OTP claims


@dataclass
class ClaimInput:
    """What a caller may ask of an OTP. Values arrive as the caller sent them."""

    watermark: Any = None
    watermark_template_id: Any = None
    domains: Any = None
    ip_geo: Any = None
    user_id: str = ""
    name: str = ""
    email: str = ""
    player: Any = None
    policy_id: Any = None
    offline: Any = None
    extra: dict[str, Any] = field(default_factory=dict)


def build_claims(org: Organization, video: Video, given: ClaimInput) -> dict[str, Any]:
    if given.policy_id not in (None, ""):
        raise bad(
            "policy_unavailable",
            "Security policies are not available yet. Send whitelisthref and ipGeo instead.",
        )
    if isinstance(given.offline, dict) and given.offline.get("allowed") is True:
        raise bad("offline_unavailable", "Offline playback is not available on this plan yet.")
    if video.deleted_at is not None:
        raise bad("video_not_found", "No video with this id.", 404)
    if video.status != VideoStatus.READY:
        raise bad(
            "video_not_ready", "This video is still processing. Try again when it is ready.", 409
        )

    try:
        layers = watermark.parse(given.watermark)
    except watermark.WatermarkError as exc:
        raise bad("invalid_watermark", str(exc)) from exc
    if not layers and given.watermark_template_id not in (None, ""):
        template = WatermarkTemplate.unscoped.filter(
            organization=org, pk=_int(given.watermark_template_id)
        ).first()
        if template is None:
            raise bad("watermark_template_not_found", "No watermark template with this id.", 404)
        layers = template.layers
    elif not layers and given.watermark is None:
        # Sending an empty list is how a caller asks for no watermark.
        layers = watermark.for_viewer(
            email=str(given.email or ""),
            name=str(given.name or ""),
            user_id=str(given.user_id or ""),
        )

    try:
        domains = rules.parse_domains(given.domains)
        ip_geo = rules.parse_ip_geo(given.ip_geo)
    except rules.RuleError as exc:
        raise bad("invalid_rules", str(exc)) from exc

    player = None
    if given.player not in (None, ""):
        profile = PlayerProfile.unscoped.filter(organization=org, pk=_int(given.player)).first()
        if profile is None:
            raise bad("player_not_found", "No player profile with this id.", 404)
        player = profile.pk

    return {
        "org": str(org.pk),
        "video": video.pk,
        "vid": video.public_id,
        "domains": domains,
        "ipGeo": ip_geo,
        "userId": str(given.user_id or "")[:128],
        "name": str(given.name or "")[:100],
        "email": str(given.email or "")[:254],
        "watermark": layers,
        "player": player,
    }


def _int(value: Any) -> int:
    try:
        return int(value)
    except (TypeError, ValueError):
        return 0


def player_url(token: str, info: str, **params: Any) -> str:
    query = {"otp": token, "playbackInfo": info}
    query.update({k: v for k, v in params.items() if v not in (None, "")})
    return f"{str(settings.PLAYER_URL).rstrip('/')}/v1/?{urlencode(query)}"


def preview(org: Organization, video: Video, given: ClaimInput) -> dict[str, str]:
    """A short OTP for the dashboard's own preview: same claims, no site rules."""
    claims = build_claims(org, video, given)
    claims["preview"] = True
    claims["domains"] = []
    claims["ipGeo"] = {}
    token = otp.issue(claims, PREVIEW_TTL)
    info = otp.playback_info(video.public_id)
    return {"otp": token, "playback_info": info, "player_url": player_url(token, info)}


# ----------------------------------------------------------------------------- registered websites


def registered_sites(org_id: Any) -> list[str]:
    row = PlaybackSettings.unscoped.filter(organization_id=org_id).only("domains").first()
    return list(row.domains) if row else []


def save_registered_sites(
    org: Organization, domains: list[str], user: User, request: HttpRequest | None
) -> list[str]:
    try:
        clean = rules.parse_domains(domains)
    except rules.RuleError as exc:
        raise bad("invalid_rules", str(exc)) from exc
    row, _ = PlaybackSettings.unscoped.update_or_create(
        organization=org, defaults={"domains": clean}
    )
    audit.record(
        organization=org,
        action="security.sites_changed",
        actor=user,
        target=row,
        request=request,
        domains=clean,
    )
    return clean


# ----------------------------------------------------------------------------- quick embeds


def create_quick_embed(
    org: Organization,
    video: Video,
    *,
    label: str,
    days: int,
    given: ClaimInput,
    user: User,
    request: HttpRequest | None,
) -> tuple[QuickEmbed, str]:
    if not 1 <= days <= otp.QUICK_EMBED_MAX_DAYS:
        raise bad("invalid_expiry", f"Links can last 1 to {otp.QUICK_EMBED_MAX_DAYS} days.")
    live = QuickEmbed.unscoped.filter(
        video=video, revoked_at=None, expires_at__gt=timezone.now()
    ).count()
    if live >= MAX_QUICK_EMBEDS_PER_VIDEO:
        raise bad("embed_limit", "This video has too many active links. Revoke some first.", 409)
    claims = build_claims(org, video, given)
    registered = registered_sites(org.pk)
    outside = [d for d in claims["domains"] if not rules.domain_covered(d, registered)]
    if registered and outside:
        raise bad(
            "site_not_registered",
            f"{outside[0]} is not one of your registered websites. Add it on the Security page.",
        )
    expires_at = timezone.now() + timedelta(days=days)
    token, digest, stored = otp.issue_static(claims, expires_at)
    embed = QuickEmbed.unscoped.create(
        organization=org,
        video=video,
        label=label.strip()[:80],
        token_hash=digest,
        claims=stored,
        expires_at=expires_at,
        created_by=user,
    )
    audit.record(
        organization=org,
        action="embed.created",
        actor=user,
        target=embed,
        request=request,
        video=video.public_id,
        days=days,
    )
    return embed, token


def revoke_quick_embed(embed: QuickEmbed, user: User, request: HttpRequest | None) -> None:
    if embed.revoked_at is None:
        embed.revoked_at = timezone.now()
        embed.save(update_fields=["revoked_at", "updated_at"])
        audit.record(
            organization=embed.organization,
            action="embed.revoked",
            actor=user,
            target=embed,
            request=request,
        )


# ----------------------------------------------------------------------------- player profiles


@transaction.atomic
def save_profile(
    org: Organization,
    profile: PlayerProfile | None,
    *,
    name: str | None,
    options: Any,
    is_default: bool | None,
) -> PlayerProfile:
    if profile is None:
        if PlayerProfile.unscoped.filter(organization=org).count() >= MAX_PROFILES:
            raise bad("profile_limit", f"Up to {MAX_PROFILES} player profiles.", 409)
        profile = PlayerProfile(organization=org)
        if not PlayerProfile.unscoped.filter(organization=org).exists():
            is_default = True
    if name is not None:
        profile.name = name.strip()[:80] or "Untitled player"
    if options is not None:
        problems = theme.problems(options)
        if problems:
            key, message = next(iter(problems.items()))
            raise bad("invalid_options", f"{key}: {message}")
        profile.options = {k: v for k, v in theme.normalize(options).items() if k in options}
    if is_default:
        PlayerProfile.unscoped.filter(organization=org, is_default=True).exclude(
            pk=profile.pk
        ).update(is_default=False)
        profile.is_default = True
    elif is_default is False and profile.is_default:
        raise bad("default_required", "Make another profile the default first.", 409)
    profile.save()
    return profile


def delete_profile(profile: PlayerProfile) -> None:
    if profile.is_default:
        raise bad("default_required", "The default profile can't be deleted.", 409)
    profile.delete()


# ----------------------------------------------------------------------------- watermark templates


def save_template(
    org: Organization, template: WatermarkTemplate | None, *, name: str | None, layers: Any
) -> WatermarkTemplate:
    if template is None:
        if WatermarkTemplate.unscoped.filter(organization=org).count() >= MAX_TEMPLATES:
            raise bad("template_limit", f"Up to {MAX_TEMPLATES} watermark templates.", 409)
        template = WatermarkTemplate(organization=org)
    if name is not None:
        template.name = name.strip()[:80] or "Untitled watermark"
    if layers is not None:
        try:
            parsed = watermark.parse(layers)
        except watermark.WatermarkError as exc:
            raise bad("invalid_watermark", str(exc)) from exc
        if not parsed:
            raise bad("invalid_watermark", "Add at least one layer.")
        template.layers = parsed
    template.save()
    return template


# ----------------------------------------------------------------------------- chapters


@transaction.atomic
def replace_chapters(video: Video, items: list[dict[str, Any]]) -> list[Chapter]:
    if len(items) > Chapter.MAX_PER_VIDEO:
        raise bad("too_many_chapters", f"Up to {Chapter.MAX_PER_VIDEO} chapters.")
    duration = float(video.duration or 0)
    seen: set[float] = set()
    rows = []
    for i, item in enumerate(sorted(items, key=lambda c: float(c["start"])), start=1):
        start = round(float(item["start"]), 3)
        title = str(item["title"]).strip()
        if not title:
            raise bad("invalid_chapter", f"Chapter {i} needs a title.")
        if start < 0 or (duration and start >= duration):
            raise bad("invalid_chapter", f"“{title}” starts outside the video.")
        if start in seen:
            raise bad("invalid_chapter", f"Two chapters start at {start:g} seconds.")
        seen.add(start)
        rows.append(
            Chapter(
                organization_id=video.organization_id, video=video, start=start, title=title[:100]
            )
        )
    Chapter.unscoped.filter(video=video).delete()
    Chapter.unscoped.bulk_create(rows)
    return list(Chapter.unscoped.filter(video=video).order_by("start"))


# ----------------------------------------------------------------------------- subtitles


def _language(value: Any) -> str:
    text = str(value or "").strip()
    if not text or len(text) > 35 or not all(part.isalnum() for part in text.split("-")):
        raise bad("invalid_language", "Use a language code like en, hi or pt-BR.")
    return text


def _check_room(video: Video, language: str, exclude: int | None = None) -> None:
    tracks = Subtitle.unscoped.filter(video=video)
    if exclude:
        tracks = tracks.exclude(pk=exclude)
    if tracks.filter(language__iexact=language).exists():
        raise bad("language_taken", "This video already has captions in that language.", 409)
    if tracks.count() >= Subtitle.MAX_PER_VIDEO:
        raise bad("too_many_tracks", f"Up to {Subtitle.MAX_PER_VIDEO} caption tracks.", 409)


@transaction.atomic
def _make_default(subtitle: Subtitle) -> None:
    Subtitle.unscoped.filter(video_id=subtitle.video_id, is_default=True).exclude(
        pk=subtitle.pk
    ).update(is_default=False)


def create_subtitle(
    video: Video,
    *,
    language: Any,
    label: str,
    source: str,
    cues: list[Any] | None = None,
    data: bytes | None = None,
    filename: str = "",
) -> Subtitle:
    lang = _language(language)
    _check_room(video, lang)
    try:
        parsed = (
            captions.parse(data)
            if data is not None
            else captions.validate(cues or [], duration=video.duration, max_cues=Subtitle.MAX_CUES)
        )
        if data is not None:
            parsed = captions.validate(parsed, duration=video.duration, max_cues=Subtitle.MAX_CUES)
    except captions.CaptionError as exc:
        raise bad("invalid_captions", str(exc)) from exc
    first = not Subtitle.unscoped.filter(video=video).exists()
    try:
        return Subtitle.unscoped.create(
            organization_id=video.organization_id,
            video=video,
            language=lang,
            label=(label.strip() or lang)[:60],
            source=source,
            cues=parsed,
            original_filename=filename[:255],
            is_default=first,
        )
    except IntegrityError as exc:
        raise bad(
            "language_taken", "This video already has captions in that language.", 409
        ) from exc


def update_subtitle(subtitle: Subtitle, changes: dict[str, Any]) -> Subtitle:
    if "language" in changes:
        lang = _language(changes["language"])
        _check_room(subtitle.video, lang, exclude=subtitle.pk)
        subtitle.language = lang
    if "label" in changes:
        subtitle.label = str(changes["label"]).strip()[:60] or subtitle.language
    if "enabled" in changes:
        subtitle.enabled = bool(changes["enabled"])
    if "cues" in changes:
        if subtitle.status == Subtitle.Status.PROCESSING:
            raise bad("captions_busy", "These captions are still being generated.", 409)
        try:
            subtitle.cues = captions.validate(
                changes["cues"], duration=subtitle.video.duration, max_cues=Subtitle.MAX_CUES
            )
        except captions.CaptionError as exc:
            raise bad("invalid_captions", str(exc)) from exc
        if subtitle.source == Subtitle.Source.AI:
            subtitle.source = Subtitle.Source.MANUAL
    with transaction.atomic():
        if changes.get("is_default") is True:
            _make_default(subtitle)
            subtitle.is_default = True
        elif changes.get("is_default") is False:
            subtitle.is_default = False
        subtitle.save()
    return subtitle


def generate_subtitle(video: Video, language: Any, label: str) -> Subtitle:
    """Queue automatic captions (speech recognition on our own workers; no paid service)."""
    if not settings.CAPTIONS_ENABLED:
        raise bad(
            "captions_unavailable",
            "Automatic captions are not set up on this server. Upload a caption file instead.",
            409,
        )
    if not video.has_audio:
        raise bad("no_audio", "This video has no audio track to transcribe.", 409)
    lang = _language(language) if language not in (None, "", "auto") else "auto"
    if lang != "auto":
        _check_room(video, lang)
    placeholder = lang if lang != "auto" else f"auto-{video.version}"
    _check_room(video, placeholder)
    subtitle = Subtitle.unscoped.create(
        organization_id=video.organization_id,
        video=video,
        language=placeholder,
        label=(label.strip() or "Automatic captions")[:60],
        source=Subtitle.Source.AI,
        status=Subtitle.Status.PROCESSING,
        enabled=False,
    )
    from workers.captions import transcribe

    transaction.on_commit(lambda: transcribe.delay(subtitle.pk, lang))
    return subtitle
