"""Who may start playback: domain whitelist, IP lists and countries.

Domains come from the embedding page (the player reports ``location.ancestorOrigins`` and
``document.referrer``). The browser sets those, not the viewer, but a script calling the API
directly could send anything, so a domain whitelist keeps honest sites honest; the OTP's short
lifetime and the IP and session rules are what stop replays.
"""

from __future__ import annotations

import ipaddress
import re
from dataclasses import dataclass
from typing import Any
from urllib.parse import urlsplit

_HOST = re.compile(r"^(\*\.)?([a-z0-9-]{1,63}\.)*[a-z0-9-]{1,63}(:\d{1,5})?$")
_COUNTRY = re.compile(r"^[A-Z]{2}$")
MAX_ENTRIES = 100


class RuleError(ValueError):
    pass


@dataclass(frozen=True)
class Refusal:
    code: str
    message: str


# ----------------------------------------------------------------------------- parsing (OTP time)


def parse_domains(value: Any) -> list[str]:
    """``"a.com, *.b.com"`` or a list. Entries are hosts, optionally with a port or a ``*.``."""
    if value in (None, "", []):
        return []
    items = value.split(",") if isinstance(value, str) else value
    if not isinstance(items, list):
        raise RuleError("Domains must be a comma-separated string or a list.")
    out: list[str] = []
    for item in items:
        raw = str(item).strip().lower()
        if not raw:
            continue
        host = urlsplit(raw).netloc if "://" in raw else raw.split("/")[0]
        if not _HOST.match(host):
            raise RuleError(f"“{item}” is not a domain like example.com or *.example.com.")
        out.append(host)
    if len(out) > MAX_ENTRIES:
        raise RuleError(f"Up to {MAX_ENTRIES} domains.")
    return sorted(set(out))


def _networks(values: Any, label: str) -> list[str]:
    if values in (None, "", []):
        return []
    if not isinstance(values, list):
        raise RuleError(f"{label} must be a list of IP addresses or ranges.")
    out = []
    for value in values[: MAX_ENTRIES + 1]:
        try:
            out.append(str(ipaddress.ip_network(str(value).strip(), strict=False)))
        except ValueError as exc:
            raise RuleError(f"“{value}” is not an IP address or range.") from exc
    if len(out) > MAX_ENTRIES:
        raise RuleError(f"Up to {MAX_ENTRIES} entries in {label}.")
    return out


def _countries(values: Any, label: str) -> list[str]:
    if values in (None, "", []):
        return []
    if not isinstance(values, list):
        raise RuleError(f"{label} must be a list of country codes.")
    out = sorted({str(v).strip().upper() for v in values})
    bad = [c for c in out if not _COUNTRY.match(c)]
    if bad:
        raise RuleError(f"“{bad[0]}” is not a two-letter country code (ISO 3166-1), like US.")
    return out


def parse_ip_geo(value: Any) -> dict[str, list[str]]:
    """``{"allow": [countries], "block": [countries], "except": [IPs], "ips": [IPs]}``.

    ``allow`` plays only in those countries and ``block`` refuses those countries. Addresses in
    ``except`` skip both country checks. ``ips``, when set, plays only from those addresses.
    """
    if value in (None, "", {}):
        return {}
    if not isinstance(value, dict):
        raise RuleError("ipGeo must be an object.")
    unknown = set(value) - {"allow", "block", "except", "ips"}
    if unknown:
        raise RuleError(f"Unknown ipGeo field: {sorted(unknown)[0]}.")
    rules = {
        "allow": _countries(value.get("allow"), "allow"),
        "block": _countries(value.get("block"), "block"),
        "except": _networks(value.get("except"), "except"),
        "ips": _networks(value.get("ips"), "ips"),
    }
    return {k: v for k, v in rules.items() if v}


# ----------------------------------------------------------------------------- checks (session time)


def embedding_host(ancestor_origins: list[str], referrer: str) -> str | None:
    """Host of the page the iframe sits in: the parent's origin, else the referrer's host."""
    for candidate in [*ancestor_origins[:1], referrer]:
        if candidate:
            netloc = urlsplit(str(candidate)).netloc.lower()
            if netloc:
                return netloc
    return None


def host_allowed(host: str, domains: list[str]) -> bool:
    bare = host.split(":")[0]
    for entry in domains:
        if entry.startswith("*."):
            suffix = entry[1:].split(":")[0]  # ".example.com"
            if bare.endswith(suffix) and bare != suffix[1:]:
                return True
        elif ":" in entry:
            if host == entry:
                return True
        elif bare in (entry, f"www.{entry}"):
            return True
    return False


def domain_covered(entry: str, domains: list[str]) -> bool:
    """Whether a rule for ``entry`` (a host or ``*.`` pattern) can only match hosts in the list."""
    if not entry.startswith("*."):
        return host_allowed(entry, domains)
    return any(
        entry == other or (other.startswith("*.") and entry.endswith(other[1:]))
        for other in domains
    )


def _in(ip: str, networks: list[str]) -> bool:
    try:
        address = ipaddress.ip_address(ip)
    except ValueError:
        return False
    return any(address in ipaddress.ip_network(n) for n in networks)


def check_registered(host: str | None, registered: list[str]) -> Refusal | None:
    """The organization's own list, on top of whatever the link allows."""
    if not registered:
        return None
    if not host:
        return Refusal(
            "site_unknown",
            "This video only plays on approved websites, and the page could not be identified.",
        )
    if not host_allowed(host, registered):
        return Refusal("site_not_registered", "This video can't be played on this website.")
    return None


def check(
    *,
    domains: list[str],
    ip_geo: dict[str, list[str]],
    host: str | None,
    ip: str | None,
    country: str | None,
) -> Refusal | None:
    if domains:
        if not host:
            return Refusal(
                "domain_unknown",
                "This video only plays on approved websites, and the page could not be identified.",
            )
        if not host_allowed(host, domains):
            return Refusal("domain_not_allowed", "This video can't be played on this website.")
    if not ip_geo:
        return None
    if ip_geo.get("ips") and not (ip and _in(ip, ip_geo["ips"])):
        return Refusal("ip_not_allowed", "This video can't be played from your network.")
    if ip and ip_geo.get("except") and _in(ip, ip_geo["except"]):
        return None
    allow, block = ip_geo.get("allow", []), ip_geo.get("block", [])
    if (allow or block) and not country:
        return Refusal("country_unknown", "Your location could not be checked for this video.")
    if allow and country not in allow:
        return Refusal("country_not_allowed", "This video isn't available in your country.")
    if country in block:
        return Refusal("country_not_allowed", "This video isn't available in your country.")
    return None
