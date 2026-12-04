"""Account-wide security settings (dashboard Security page).

**Session checks.** ``apps.playback.sessions.start`` asks ``domains_for`` which domain whitelist
to apply, runs the OTP's own rules, then ``check`` for the account-wide lists:

* *domain whitelist*: with ``override_whitelists`` off, a page must pass the OTP's (or policy's)
  whitelist **and** the account's; with it on, only the account's whitelist applies and the OTP's
  is ignored. An empty account whitelist adds no rule.
* *countries*: ``block`` refuses the listed countries, ``allow`` plays only in them. Like OTP
  country rules, they fail closed when the viewer's country is unknown.
* *IP addresses and ranges*: ``block`` refuses them, ``allow`` plays only from them.

**Original-file download** can be switched on for 24 hours; the admins get an email and it
switches itself off (``workers.analytics.expire_original_downloads``).

**FairPlay** needs a multi-DRM provider (``DRM_PROVIDER``, ``apps.license.providers``), a plan
that includes it (the trial leaves it out) and the account's Apple certificate, which the upload
validates and stores encrypted. ``fairplay_status`` reports which of those is missing; the
license service serves the stored certificate to players (``/v1/fairplay/certificate``).
"""

from __future__ import annotations

import base64
import hashlib
from dataclasses import dataclass, field
from datetime import timedelta
from typing import TYPE_CHECKING, Any

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from django.conf import settings
from django.core.cache import cache
from django.utils import timezone

from apps.core import audit
from apps.core.exceptions import ServiceError
from apps.core.roles import Role
from apps.license.keys import encrypt_text
from apps.playback import rules

from .models import ListMode, SecuritySettings

if TYPE_CHECKING:
    from django.http import HttpRequest

    from apps.accounts.models import Organization, User

CACHE_SECONDS = 60
ORIGINAL_DOWNLOAD_HOURS = 24
MAX_CERTIFICATE_BYTES = 64 * 1024
FAIRPLAY_MESSAGES = {
    "provider_required": (
        "FairPlay (Safari and iOS) needs a multi-DRM provider, which is not configured for this "
        "deployment. Until one is, Safari plays the AES-128 encrypted HLS stream. You can upload "
        "your Apple FairPlay certificate now; it is validated and stored encrypted."
    ),
    "plan_excluded": (
        "Your plan doesn't include FairPlay, so Safari and iOS play the AES-128 encrypted HLS "
        "stream. The certificate is kept and used once you're on a plan with FairPlay."
    ),
    "certificate_required": (
        "A DRM provider with FairPlay is configured. Upload your Apple FairPlay certificate to "
        "turn FairPlay on for Safari and iOS."
    ),
    "ready": (
        "FairPlay is on: Safari and iOS viewers of videos packaged with DRM get FairPlay "
        "licenses through the provider."
    ),
}
FAIRPLAY_MESSAGE = FAIRPLAY_MESSAGES["provider_required"]


def bad(code: str, message: str, status: int = 400) -> ServiceError:
    return ServiceError(code, message, status)


@dataclass(frozen=True)
class Config:
    domains: list[str] = field(default_factory=list)
    override: bool = False
    country_mode: str = ListMode.OFF
    countries: list[str] = field(default_factory=list)
    ip_mode: str = ListMode.OFF
    ips: list[str] = field(default_factory=list)


def _key(org_id: Any) -> str:
    return f"security-config:{org_id}"


def settings_row(org: Organization) -> SecuritySettings:
    row, _ = SecuritySettings.unscoped.get_or_create(organization=org)
    return row


def config_for(org_id: Any) -> Config:
    cached = cache.get(_key(org_id))
    if isinstance(cached, Config):
        return cached
    row = SecuritySettings.unscoped.filter(organization_id=org_id).first()
    config = (
        Config()
        if row is None
        else Config(
            domains=list(row.domains or []),
            override=row.override_whitelists,
            country_mode=row.country_mode,
            countries=list(row.countries or []),
            ip_mode=row.ip_mode,
            ips=list(row.ips or []),
        )
    )
    cache.set(_key(org_id), config, timeout=CACHE_SECONDS)
    return config


def domains_for(config: Config, otp_domains: list[str]) -> list[str]:
    """The domain whitelist the OTP check uses: the account's when it overrides, else the
    OTP's own."""
    return list(config.domains) if config.override else list(otp_domains)


def check(config: Config, *, host: str | None, ip: str | None, country: str | None) -> Any:
    """Account-wide rules after the OTP's. Returns a ``rules.Refusal`` or None."""
    if config.domains and not config.override:
        if not host:
            return rules.Refusal(
                "domain_unknown",
                "This video only plays on approved websites, and the page could not be identified.",
            )
        if not rules.host_allowed(host, config.domains):
            return rules.Refusal(
                "org_domain_not_allowed", "This video can't be played on this website."
            )
    if config.ip_mode != ListMode.OFF and config.ips:
        listed = bool(ip) and rules._in(ip or "", config.ips)
        if (config.ip_mode == ListMode.BLOCK and listed) or (
            config.ip_mode == ListMode.ALLOW and not listed
        ):
            return rules.Refusal("ip_not_allowed", "This video can't be played from your network.")
    if config.country_mode != ListMode.OFF and config.countries:
        if not country:
            return rules.Refusal(
                "country_unknown", "Your location could not be checked for this video."
            )
        listed = country in config.countries
        if (config.country_mode == ListMode.BLOCK and listed) or (
            config.country_mode == ListMode.ALLOW and not listed
        ):
            return rules.Refusal(
                "country_not_allowed", "This video isn't available in your country."
            )
    return None


def save(
    org: Organization, data: dict[str, Any], *, user: User | None, request: HttpRequest | None
) -> SecuritySettings:
    row = settings_row(org)
    try:
        if "domains" in data:
            row.domains = rules.parse_domains(data["domains"])
        if "countries" in data:
            row.countries = rules.parse_ip_geo({"block": data["countries"]}).get("block", [])
        if "ips" in data:
            row.ips = rules.parse_ip_geo({"ips": data["ips"]}).get("ips", [])
    except rules.RuleError as exc:
        raise bad("invalid_rules", str(exc)) from exc
    for name in ("override_whitelists", "country_mode", "ip_mode"):
        if name in data:
            setattr(row, name, data[name])
    if row.override_whitelists and not row.domains:
        raise bad(
            "domains_required",
            "Add at least one domain before overriding video and API whitelists.",
        )
    row.save()
    cache.delete(_key(org.pk))
    audit.record(
        organization=org,
        action="security.settings_changed",
        actor=user,
        target=row,
        request=request,
        fields=sorted(data),
    )
    return row


# ============================================================================= original download


def original_download_enabled(org_id: Any) -> bool:
    row = SecuritySettings.unscoped.filter(organization_id=org_id).first()
    return bool(
        row and row.original_download_until and row.original_download_until > timezone.now()
    )


def _admin_emails(org: Organization) -> list[str]:
    from apps.accounts.models import Membership

    return sorted(
        Membership.objects.filter(
            organization=org, role__in=[Role.OWNER, Role.ADMIN], user__is_active=True
        ).values_list("user__email", flat=True)
    )


def set_original_download(
    org: Organization, enabled: bool, *, user: User, request: HttpRequest | None
) -> SecuritySettings:
    from workers.emails import send_templated_email

    row = settings_row(org)
    now = timezone.now()
    if enabled:
        row.original_download_until = now + timedelta(hours=ORIGINAL_DOWNLOAD_HOURS)
        row.original_download_enabled_by = user
        row.save(
            update_fields=["original_download_until", "original_download_enabled_by", "updated_at"]
        )
        audit.record(
            organization=org,
            action="security.original_download_enabled",
            actor=user,
            target=row,
            request=request,
            until=row.original_download_until.isoformat(),
        )
        recipients = _admin_emails(org)
        if recipients:
            send_templated_email.delay(
                "original_download_enabled",
                recipients,
                {
                    "org_name": org.name,
                    "enabled_by": user.display_name,
                    "enabled_by_email": user.email,
                    "expires_at": row.original_download_until.strftime("%d %B %Y, %H:%M UTC"),
                    "hours": ORIGINAL_DOWNLOAD_HOURS,
                    "settings_url": f"{settings.DASHBOARD_URL}/security",
                },
            )
    elif row.original_download_until is not None:
        row.original_download_until = None
        row.save(update_fields=["original_download_until", "updated_at"])
        audit.record(
            organization=org,
            action="security.original_download_disabled",
            actor=user,
            target=row,
            request=request,
        )
    return row


def expire_original_downloads() -> int:
    """Switch off original-file downloads whose 24 hours are up (Celery Beat, hourly)."""
    now = timezone.now()
    count = 0
    for row in SecuritySettings.unscoped.select_related("organization").filter(
        original_download_until__lte=now
    ):
        row.original_download_until = None
        row.save(update_fields=["original_download_until", "updated_at"])
        audit.record(
            organization=row.organization,
            action="security.original_download_expired",
            target=row,
        )
        count += 1
    return count


# ============================================================================= FairPlay


def fairplay_status(org: Organization, row: SecuritySettings | None) -> dict[str, Any]:
    """FairPlay for this account: ``provider_required``, ``plan_excluded``,
    ``certificate_required`` or ``ready`` (the only one where ``available`` is true)."""
    from apps.license import drm, providers

    certificate = None
    if row is not None and row.fairplay_certificate:
        certificate = {
            "filename": row.fairplay_filename,
            "uploaded_at": row.fairplay_uploaded_at,
            **row.fairplay_info,
        }
    provider = providers.describe()
    if providers.FAIRPLAY not in provider["systems"]:
        status = "provider_required"
    elif not drm.fairplay_allowed(str(org.pk)):
        status = "plan_excluded"
    elif certificate is None:
        status = "certificate_required"
    else:
        status = "ready"
    return {
        "available": status == "ready",
        "status": status,
        "message": FAIRPLAY_MESSAGES[status],
        "provider": provider,
        "certificate": certificate,
    }


def _load_certificate(data: bytes) -> x509.Certificate:
    try:
        return x509.load_der_x509_certificate(data)
    except ValueError:
        pass
    try:
        return x509.load_pem_x509_certificate(data)
    except ValueError as exc:
        raise bad(
            "invalid_certificate",
            "This is not an X.509 certificate. Upload the .cer file Apple gave you (DER or PEM).",
        ) from exc


def upload_fairplay(
    org: Organization,
    data: bytes,
    filename: str,
    *,
    user: User,
    request: HttpRequest | None,
) -> SecuritySettings:
    if not data or len(data) > MAX_CERTIFICATE_BYTES:
        raise bad("invalid_certificate", "Certificates are 1 byte to 64 KB.")
    certificate = _load_certificate(data)
    der = certificate.public_bytes(serialization.Encoding.DER)
    expires = certificate.not_valid_after_utc
    if expires <= timezone.now():
        raise bad("certificate_expired", "This certificate has expired. Upload a current one.")
    try:
        subject = certificate.subject.rfc4514_string()
    except ValueError:
        subject = ""
    row = settings_row(org)
    row.fairplay_certificate = encrypt_text(base64.b64encode(der).decode())
    row.fairplay_filename = (filename or "fairplay.cer")[:255]
    row.fairplay_uploaded_at = timezone.now()
    row.fairplay_info = {
        "subject": subject[:300],
        "serial": format(certificate.serial_number, "x"),
        "expires_at": expires.isoformat(),
        "sha256": certificate.fingerprint(hashes.SHA256()).hex(),
    }
    row.save()
    audit.record(
        organization=org,
        action="security.fairplay_certificate_uploaded",
        actor=user,
        target=row,
        request=request,
        sha256=hashlib.sha256(der).hexdigest(),
    )
    return row


def delete_fairplay(org: Organization, *, user: User, request: HttpRequest | None) -> None:
    row = settings_row(org)
    if not row.fairplay_certificate:
        return
    row.fairplay_certificate = ""
    row.fairplay_filename = ""
    row.fairplay_info = {}
    row.fairplay_uploaded_at = None
    row.save()
    audit.record(
        organization=org,
        action="security.fairplay_certificate_deleted",
        actor=user,
        target=row,
        request=request,
    )
