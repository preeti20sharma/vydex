"""Coarse user-agent parsing (device type, browser, OS) and headless detection.

Good enough for the Devices and browsers tab and the piracy rules; no third-party database.
Order matters: Edge and Opera also say "Chrome", Chrome also says "Safari".
"""

from __future__ import annotations

import re
from dataclasses import dataclass

_BROWSERS: tuple[tuple[str, str], ...] = (
    (r"Edg(e|A|iOS)?/", "Edge"),
    (r"OPR/|Opera", "Opera"),
    (r"SamsungBrowser/", "Samsung Internet"),
    (r"Firefox/|FxiOS/", "Firefox"),
    (r"Chrome/|CriOS/|Chromium/", "Chrome"),
    (r"Safari/", "Safari"),
)
_OS: tuple[tuple[str, str], ...] = (
    (r"Windows NT", "Windows"),
    (r"iPhone|iPad|iPod", "iOS"),
    (r"Android", "Android"),
    (r"CrOS", "ChromeOS"),
    (r"Mac OS X|Macintosh", "macOS"),
    (r"Linux", "Linux"),
)
_TV = re.compile(r"SmartTV|SMART-TV|Tizen|Web0S|webOS|AppleTV|CrKey|BRAVIA|AFT[A-Z]", re.I)
_TABLET = re.compile(r"iPad|Tablet|Android(?!.*Mobile)", re.I)
_MOBILE = re.compile(r"Mobi|iPhone|iPod|Android.*Mobile", re.I)
_BOT = re.compile(r"bot|crawler|spider|curl/|wget/|python-requests|httpclient", re.I)
_HEADLESS = re.compile(r"HeadlessChrome|PhantomJS|SlimerJS|Electron/|puppeteer|playwright", re.I)


@dataclass(frozen=True)
class Client:
    device: str  # desktop, mobile, tablet, tv, bot, unknown
    browser: str
    os: str


def parse(user_agent: str) -> Client:
    ua = user_agent or ""
    if not ua:
        return Client("unknown", "Other", "Other")
    if _BOT.search(ua):
        device = "bot"
    elif _TV.search(ua):
        device = "tv"
    elif _TABLET.search(ua):
        device = "tablet"
    elif _MOBILE.search(ua):
        device = "mobile"
    else:
        device = "desktop"
    browser = next((name for pattern, name in _BROWSERS if re.search(pattern, ua)), "Other")
    if "HeadlessChrome" in ua:
        browser = "Chrome"
    os_name = next((name for pattern, name in _OS if re.search(pattern, ua)), "Other")
    return Client(device, browser, os_name)


def is_headless(user_agent: str) -> bool:
    return bool(_HEADLESS.search(user_agent or ""))
