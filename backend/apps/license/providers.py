"""DRM providers: where content keys come from, and who answers DRM license requests.

Two protection tiers share one playback flow (README "DRM and integrations"):

``Encrypted`` (always on)
    ``ClearKeyProvider`` unwraps the keys we generate at packaging time and the license service
    hands them to a valid session: HLS AES-128 (``GET /v1/keys/{kid}``) and DASH ClearKey
    (``POST /v1/clearkey``). Every browser supports it and it stops casual downloading, but a
    determined viewer's browser can see the key.

``DRM`` (when ``DRM_PROVIDER`` names a configured multi-DRM provider)
    Videos are packaged CENC (``cenc``, Widevine and PlayReady PSSH) for DASH and CBCS for HLS
    (FairPlay), with keys from ``provider.get_keys(content_id)``. Players send their license
    challenge to ``POST /v1/widevine``, ``/v1/playready`` or ``/v1/fairplay``; the license
    service checks the session exactly as it does for ClearKey and then calls
    ``provider.license_proxy(request)``, which forwards it to the vendor. We never run a
    Widevine, PlayReady or FairPlay license server ourselves: that needs Google, Microsoft and
    Apple licensing, which the vendors hold.

Providers (``DRM_PROVIDER``):

==============  ==========================================================================
``none``        The default: the Encrypted tier only (``clearkey`` is an alias)
``mock``        ``MockDrmProvider``: deterministic keys and a fake JSON license, for tests and
                local runs. It protects nothing; ``check --deploy`` refuses it (license.E003)
``pallycon``    PallyCon / DoveRunner multi-DRM (stub)
``ezdrm``       EZDRM (stub)
``axinom``      Axinom DRM (stub)
``buydrm``      BuyDRM KeyOS (stub)
==============  ==========================================================================

The vendor classes are documented stubs: they list the settings each vendor needs and raise
``ProviderNotConfigured``; no vendor API is called in this build. Picking and paying for a vendor
is the account owner's decision. Until one is implemented and configured, playback stays on the
Encrypted tier.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import struct
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any, ClassVar, Protocol

from django.conf import settings

from .keys import unwrap
from .models import ContentKey

WIDEVINE = "widevine"
PLAYREADY = "playready"
FAIRPLAY = "fairplay"
DRM_SYSTEMS = (WIDEVINE, PLAYREADY, FAIRPLAY)
SYSTEM_LABELS = {WIDEVINE: "Widevine", PLAYREADY: "PlayReady", FAIRPLAY: "FairPlay"}
# DASH systems (CENC) and HLS systems (CBCS).
CENC_SYSTEMS = (WIDEVINE, PLAYREADY)
CBCS_SYSTEMS = (FAIRPLAY,)

# DRM system ids (dashif.org/identifiers/content_protection).
SYSTEM_IDS = {
    WIDEVINE: "edef8ba979d64acea3c827dcd51d21ed",
    PLAYREADY: "9a04f07998404286ab92e65be0885f95",
    FAIRPLAY: "94ce86fb07ff4f43adb893d2fa968ca2",
}

# ``ContentKey.wrapping`` for keys a DRM provider holds: nothing is stored, and the ClearKey and
# HLS-key endpoints never release them.
DRM_WRAPPING = "drm"


class ProviderNotConfigured(RuntimeError):
    """No usable DRM provider: the license service answers ``503 drm_unavailable``."""


class LicenseError(RuntimeError):
    """The provider refused or failed a license request (answered as ``502 license_failed``)."""


# ----------------------------------------------------------------------------- data


@dataclass(frozen=True)
class SystemData:
    """One DRM system's signalling for a content key."""

    system: str
    pssh: str = ""  # base64 PSSH box; FairPlay signals through the HLS key URI instead
    key_uri: str = ""  # FairPlay: the ``skd://`` URI written into the HLS playlist


@dataclass(frozen=True)
class PackagingKey:
    """What the packager needs for one package: ``provider.get_keys(content_id)``."""

    content_id: str
    kid: str  # 32 hex
    key: bytes  # 16 bytes
    iv: str  # 32 hex; the constant IV for CBCS
    systems: dict[str, SystemData] = field(default_factory=dict)

    def pssh_hex(self, systems: tuple[str, ...]) -> str:
        """Concatenated PSSH boxes of these systems, hex, for Shaka Packager's ``--pssh``."""
        boxes = [
            base64.b64decode(data.pssh)
            for name, data in self.systems.items()
            if name in systems and data.pssh
        ]
        return b"".join(boxes).hex()


@dataclass(frozen=True)
class LicensePolicy:
    """The rules the license must carry, decided by the license service (``apps.license.drm``)."""

    persistent: bool
    duration_seconds: int
    expires_at: datetime
    rental_seconds: int = 0


@dataclass(frozen=True)
class LicenseRequest:
    """A player's license challenge, after the session check."""

    system: str
    challenge: bytes
    content_id: str
    kid: str
    policy: LicensePolicy
    user_id: str = ""
    session_id: str = ""
    certificate: bytes | None = None  # FairPlay: the account's Apple certificate (DER)


@dataclass(frozen=True)
class LicenseResponse:
    body: bytes
    content_type: str = "application/octet-stream"


class DrmProvider(Protocol):
    """The adapter every provider implements (the brief's ``getKeys`` / ``licenseProxy``)."""

    name: str
    label: str
    systems: tuple[str, ...]
    persistent_licenses: bool

    def configured(self) -> bool:
        """True when the provider can package and license: real DRM is on."""
        ...

    def get_keys(self, content_id: str) -> PackagingKey:
        """Packaging: the key id, key, IV and per-system PSSH for one content id."""
        ...

    def license_proxy(self, request: LicenseRequest) -> LicenseResponse:
        """Playback: forward the player's challenge with ``request.policy``; return the
        license to hand back to the player as is."""
        ...


# ----------------------------------------------------------------------------- PSSH boxes


def pssh_box(system: str, data: bytes, kids: list[str] | None = None) -> bytes:
    """An ISO BMFF ``pssh`` box (version 1 when key ids are given, else 0)."""
    system_id = bytes.fromhex(SYSTEM_IDS[system])
    version = 1 if kids else 0
    body = system_id
    if kids:
        body += struct.pack(">I", len(kids)) + b"".join(bytes.fromhex(k) for k in kids)
    body += struct.pack(">I", len(data)) + data
    header = struct.pack(">I", 8 + 4 + len(body)) + b"pssh" + bytes([version, 0, 0, 0])
    return header + body


def widevine_pssh_data(kid: str, content_id: str) -> bytes:
    """Widevine's ``WidevinePsshData`` protobuf: ``key_ids`` (2) and ``content_id`` (4)."""
    kid_bytes = bytes.fromhex(kid)
    cid = content_id.encode()
    return b"\x12" + bytes([len(kid_bytes)]) + kid_bytes + b"\x22" + bytes([len(cid)]) + cid


def playready_pssh_data(kid: str, la_url: str = "") -> bytes:
    """A PlayReady Object with one WRM header (v4.0), as PlayReady PSSH data carries."""
    guid = bytes.fromhex(kid)
    # PlayReady writes key ids as little-endian GUIDs.
    le = guid[3::-1] + guid[5:3:-1] + guid[7:5:-1] + guid[8:]
    kid_b64 = base64.b64encode(le).decode()
    la = f"<LA_URL>{la_url}</LA_URL>" if la_url else ""
    xml = (
        '<WRMHEADER xmlns="http://schemas.microsoft.com/DRM/2007/03/PlayReadyHeader" '
        'version="4.0.0.0"><DATA><PROTECTINFO><KEYLEN>16</KEYLEN><ALGID>AESCTR</ALGID>'
        f"</PROTECTINFO><KID>{kid_b64}</KID>{la}</DATA></WRMHEADER>"
    ).encode("utf-16-le")
    record = struct.pack("<HH", 1, len(xml)) + xml
    return struct.pack("<IH", 4 + 2 + len(record), 1) + record


# ----------------------------------------------------------------------------- ClearKey


class ClearKeyProvider:
    """The Encrypted tier: keys we generated at packaging time, wrapped in ``ContentKey``."""

    name = "clearkey"
    label = "Encrypted (AES-128 / ClearKey)"
    systems: tuple[str, ...] = ()
    persistent_licenses = False

    def configured(self) -> bool:
        return False  # not a DRM provider: there is no license to proxy

    def keys(self, kids: list[str]) -> dict[str, bytes]:
        """The 16-byte keys for these key ids (32 hex), for ids we hold. Keys a DRM provider
        holds (``DRM_WRAPPING``) are never returned."""
        rows = (
            ContentKey.unscoped.filter(kid__in=kids)
            .exclude(wrapping=DRM_WRAPPING)
            .only("kid", "encrypted_key", "wrapping")
        )
        return {row.kid: unwrap(row.encrypted_key, row.wrapping) for row in rows}

    def get_keys(self, content_id: str) -> PackagingKey:
        """A fresh random key with no DRM signalling (the packaging worker wraps and stores it)."""
        from .keys import generate_key

        generated = generate_key()
        return PackagingKey(content_id, generated.kid, generated.key, generated.iv)

    def license_proxy(self, request: LicenseRequest) -> LicenseResponse:
        raise ProviderNotConfigured(
            "No DRM provider is configured, so there is no Widevine, PlayReady or FairPlay "
            "license service. Set DRM_PROVIDER (README: DRM and integrations)."
        )


# ----------------------------------------------------------------------------- mock


class MockDrmProvider:
    """Deterministic keys and a fake license, for tests and local runs. **Not DRM**: the license
    is JSON that no CDM accepts, so real players fail at the license step. It exists so the
    packaging commands, the session's ``drm`` block, the license endpoints, FairPlay gating and
    offline rental rules can be exercised end to end without a vendor account.

    Keys derive from ``DRM_MOCK_SECRET`` (else ``SECRET_KEY``) and the content id, so the same
    content id always gets the same key, as a vendor's key service would.
    """

    name = "mock"
    label = "Mock DRM (testing only)"
    systems: tuple[str, ...] = DRM_SYSTEMS
    persistent_licenses = True

    def configured(self) -> bool:
        return True

    def _derive(self, purpose: str, content_id: str) -> bytes:
        secret = str(getattr(settings, "DRM_MOCK_SECRET", "") or settings.SECRET_KEY)
        message = f"{purpose}:{content_id}".encode()
        return hmac.new(secret.encode(), message, hashlib.sha256).digest()[:16]

    def get_keys(self, content_id: str) -> PackagingKey:
        kid = self._derive("kid", content_id).hex()
        key = self._derive("key", content_id)
        iv = self._derive("iv", content_id).hex()
        widevine = pssh_box(WIDEVINE, widevine_pssh_data(kid, content_id))
        playready = pssh_box(PLAYREADY, playready_pssh_data(kid), [kid])
        return PackagingKey(
            content_id=content_id,
            kid=kid,
            key=key,
            iv=iv,
            systems={
                WIDEVINE: SystemData(WIDEVINE, base64.b64encode(widevine).decode()),
                PLAYREADY: SystemData(PLAYREADY, base64.b64encode(playready).decode()),
                FAIRPLAY: SystemData(FAIRPLAY, key_uri=f"skd://{content_id}"),
            },
        )

    def license_proxy(self, request: LicenseRequest) -> LicenseResponse:
        if request.system not in self.systems:
            raise LicenseError(f"The mock provider has no {request.system} license.")
        if request.system == FAIRPLAY and not request.certificate:
            raise LicenseError("FairPlay needs the account's Apple certificate.")
        policy = request.policy
        body = {
            "provider": self.name,
            "mock": True,
            "system": request.system,
            "contentId": request.content_id,
            "keyId": request.kid,
            "userId": request.user_id,
            "challengeSha256": hashlib.sha256(request.challenge).hexdigest(),
            "persistent": policy.persistent,
            "licenseDurationSeconds": policy.duration_seconds,
            "rentalSeconds": policy.rental_seconds,
            "expiresAt": policy.expires_at.astimezone(UTC).isoformat().replace("+00:00", "Z"),
        }
        return LicenseResponse(json.dumps(body).encode(), "application/json")


# ----------------------------------------------------------------------------- vendor stubs


class VendorStub:
    """A multi-DRM vendor this build documents but does not call.

    ``required_settings`` names what an implementation would read. To add a vendor: implement
    ``get_keys`` with its key-provisioning API (CPIX or its own REST API, returning key id, key,
    IV and PSSH per system) and ``license_proxy`` with its license endpoint (usually a signed
    per-request token naming the content id, the user and ``request.policy``, sent with the
    challenge), then make ``configured()`` return True once those settings are present.
    """

    name: str = ""
    label: str = ""
    systems: tuple[str, ...] = DRM_SYSTEMS
    persistent_licenses = False  # until implemented: offline needs persistent licenses
    required_settings: ClassVar[tuple[str, ...]] = ()
    docs: ClassVar[str] = ""

    def missing_settings(self) -> list[str]:
        return [s for s in self.required_settings if not getattr(settings, s, "")]

    def configured(self) -> bool:
        return False

    def _not_configured(self) -> ProviderNotConfigured:
        missing = self.missing_settings()
        need = f" Missing settings: {', '.join(missing)}." if missing else ""
        return ProviderNotConfigured(
            f"{self.label} is a documented stub in this build: its API is not called, so "
            f"playback stays on the Encrypted (AES-128/ClearKey) tier.{need} "
            f"See apps/license/providers.py and {self.docs}."
        )

    def get_keys(self, content_id: str) -> PackagingKey:
        raise self._not_configured()

    def license_proxy(self, request: LicenseRequest) -> LicenseResponse:
        raise self._not_configured()


class PallyConProvider(VendorStub):
    """PallyCon / DoveRunner multi-DRM.

    * ``DRM_PALLYCON_SITE_ID``: the four-character site id.
    * ``DRM_PALLYCON_SITE_KEY``: signs license tokens (AES-256 key, base64).
    * ``DRM_PALLYCON_ACCESS_KEY``: authenticates the CPIX key-provisioning API.
    * ``DRM_PALLYCON_KMS_URL``: the CPIX endpoint for packaging keys.
    * ``DRM_PALLYCON_LICENSE_URL``: the license endpoint the challenge is forwarded to.
    """

    name = "pallycon"
    label = "PallyCon / DoveRunner"
    required_settings = (
        "DRM_PALLYCON_SITE_ID",
        "DRM_PALLYCON_SITE_KEY",
        "DRM_PALLYCON_ACCESS_KEY",
        "DRM_PALLYCON_KMS_URL",
        "DRM_PALLYCON_LICENSE_URL",
    )
    docs = "the vendor's CPIX and license-token documentation"


class EzdrmProvider(VendorStub):
    """EZDRM.

    * ``DRM_EZDRM_USERNAME`` / ``DRM_EZDRM_PASSWORD``: the account that requests keys.
    * ``DRM_EZDRM_KEY_URL``: the CPIX key-provisioning endpoint.
    * ``DRM_EZDRM_LICENSE_URL``: license endpoint (per system, with the profile id).
    * ``DRM_EZDRM_AUTH_SECRET``: signs the per-request authorization the license URL carries.
    """

    name = "ezdrm"
    label = "EZDRM"
    required_settings = (
        "DRM_EZDRM_USERNAME",
        "DRM_EZDRM_PASSWORD",
        "DRM_EZDRM_KEY_URL",
        "DRM_EZDRM_LICENSE_URL",
        "DRM_EZDRM_AUTH_SECRET",
    )
    docs = "the vendor's key-provisioning and license documentation"


class AxinomProvider(VendorStub):
    """Axinom DRM.

    * ``DRM_AXINOM_TENANT_ID``: the tenant the keys belong to.
    * ``DRM_AXINOM_MANAGEMENT_KEY_ID`` / ``DRM_AXINOM_MANAGEMENT_KEY``: Key Service (CPIX) auth.
    * ``DRM_AXINOM_COMMUNICATION_KEY_ID`` / ``DRM_AXINOM_COMMUNICATION_KEY``: sign the license
      service message (a JWT naming the key ids, the user and the policy).
    * ``DRM_AXINOM_LICENSE_URL``: the license service base URL.
    """

    name = "axinom"
    label = "Axinom DRM"
    required_settings = (
        "DRM_AXINOM_TENANT_ID",
        "DRM_AXINOM_MANAGEMENT_KEY_ID",
        "DRM_AXINOM_MANAGEMENT_KEY",
        "DRM_AXINOM_COMMUNICATION_KEY_ID",
        "DRM_AXINOM_COMMUNICATION_KEY",
        "DRM_AXINOM_LICENSE_URL",
    )
    docs = "the vendor's Key Service and license service documentation"


class BuyDrmProvider(VendorStub):
    """BuyDRM KeyOS.

    * ``DRM_BUYDRM_USER_KEY``: identifies the account to the key and license services.
    * ``DRM_BUYDRM_SIGNING_KEY``: signs the per-request authentication XML (customdata).
    * ``DRM_BUYDRM_KEY_URL``: the CPIX key-provisioning endpoint.
    * ``DRM_BUYDRM_LICENSE_URL``: the license endpoint.
    """

    name = "buydrm"
    label = "BuyDRM KeyOS"
    required_settings = (
        "DRM_BUYDRM_USER_KEY",
        "DRM_BUYDRM_SIGNING_KEY",
        "DRM_BUYDRM_KEY_URL",
        "DRM_BUYDRM_LICENSE_URL",
    )
    docs = "the vendor's KeyOS documentation"


VENDORS: dict[str, type[VendorStub]] = {
    cls.name: cls for cls in (PallyConProvider, EzdrmProvider, AxinomProvider, BuyDrmProvider)
}
NO_DRM = {"", "none", "clearkey"}


def provider_name() -> str:
    return str(getattr(settings, "DRM_PROVIDER", "none") or "none").strip().lower()


def get_provider() -> DrmProvider:
    """The provider ``DRM_PROVIDER`` names (ClearKey when none). Raises
    ``ProviderNotConfigured`` for a name this build does not know."""
    name = provider_name()
    if name in NO_DRM:
        return ClearKeyProvider()
    if name == MockDrmProvider.name:
        return MockDrmProvider()
    vendor = VENDORS.get(name)
    if vendor is not None:
        return vendor()
    known = ", ".join(["none", "mock", *VENDORS])
    raise ProviderNotConfigured(f"Unknown DRM_PROVIDER {name!r}. Use one of: {known}.")


def drm_provider() -> DrmProvider | None:
    """The DRM provider when real DRM is on (a configured provider), else None: the Encrypted
    tier. Never raises."""
    try:
        provider = get_provider()
    except ProviderNotConfigured:
        return None
    return provider if provider.configured() else None


def clearkey() -> ClearKeyProvider:
    """The key store the Encrypted tier's endpoints use, whatever DRM provider is configured
    (live streams and videos packaged before DRM was switched on keep playing)."""
    return ClearKeyProvider()


def describe() -> dict[str, Any]:
    """Provider status for the dashboard (Security, FairPlay tab)."""
    name = provider_name()
    try:
        provider: DrmProvider | None = get_provider()
    except ProviderNotConfigured:
        provider = None
    configured = bool(provider and provider.configured())
    return {
        "name": None if name in NO_DRM else name,
        "label": provider.label if provider and name not in NO_DRM else None,
        "configured": configured,
        "systems": list(provider.systems) if provider and configured else [],
        "persistent_licenses": bool(provider and configured and provider.persistent_licenses),
    }
