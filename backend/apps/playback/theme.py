"""Player profile options: defaults and validation.

The same shape is typed in ``frontend/packages/player-sdk/src/theme.ts`` (``PlayerTheme``); keep
the two in step. Unknown keys are dropped and bad values fall back to the default, so an old
profile never breaks the player.
"""

from __future__ import annotations

import re
from typing import Any
from urllib.parse import urlsplit

HEX = re.compile(r"^#[0-9a-fA-F]{6}$")
SPEEDS = (0.25, 0.5, 0.75, 1.0, 1.25, 1.5, 1.75, 2.0, 2.5, 3.0)

DEFAULT_THEME: dict[str, Any] = {
    "primaryColor": "#14B8A6",
    "playButtonShape": "circle",  # circle | rounded | square
    "skipButtons": True,
    "skipSeconds": 10,
    "speedControl": True,
    "speeds": [0.5, 0.75, 1.0, 1.25, 1.5, 2.0],
    "captionsControl": True,
    "captionSearch": False,
    "captionColor": "#FFFFFF",
    "captionBackground": "#000000",
    "captionBackgroundOpacity": 0.75,
    "captionSize": "medium",  # small | medium | large
    "progressBar": True,
    "timeText": True,
    "durationPosition": "right",  # left: with the play button; right: before the settings
    "volumeControl": True,
    "qualityControl": True,
    "qualityLabels": {},  # {"1080": "Full HD"}
    "fullscreen": True,
    "airplay": True,
    "pictureInPicture": True,
    "settingsMenu": True,  # speed, quality and captions in one menu instead of three buttons
    "keyboardShortcuts": True,
    "chapters": True,
    "autoResume": "ask",  # off | ask | auto (remembered per video in the viewer's browser)
    "replayAtEnd": True,
    "lockControls": False,  # mobile SDKs only
    "logoUrl": "",
    "logoLink": "",
    "logoPosition": "top-right",  # top-left | top-right | bottom-left | bottom-right
    "endScreen": {"enabled": False, "text": "", "buttonLabel": "", "buttonUrl": ""},
}

_CHOICES = {
    "playButtonShape": ("circle", "rounded", "square"),
    "captionSize": ("small", "medium", "large"),
    "durationPosition": ("left", "right"),
    "autoResume": ("off", "ask", "auto"),
    "logoPosition": ("top-left", "top-right", "bottom-left", "bottom-right"),
}


def _https_url(value: Any, *, max_length: int = 500) -> str:
    if not isinstance(value, str) or not value or len(value) > max_length:
        return ""
    parts = urlsplit(value)
    return value if parts.scheme == "https" and parts.netloc else ""


def _text(value: Any, max_length: int) -> str:
    return value.strip()[:max_length] if isinstance(value, str) else ""


def normalize(options: Any) -> dict[str, Any]:
    """A complete, valid theme from whatever was stored or posted."""
    src = options if isinstance(options, dict) else {}
    theme: dict[str, Any] = {}
    for key, default in DEFAULT_THEME.items():
        value = src.get(key, default)
        if key in _CHOICES:
            theme[key] = value if value in _CHOICES[key] else default
        elif isinstance(default, bool):
            theme[key] = value if isinstance(value, bool) else default
        elif key in {"primaryColor", "captionColor", "captionBackground"}:
            theme[key] = value.upper() if isinstance(value, str) and HEX.match(value) else default
        elif key == "skipSeconds":
            theme[key] = value if isinstance(value, int) and 1 <= value <= 120 else default
        elif key == "captionBackgroundOpacity":
            ok = isinstance(value, int | float) and 0 <= value <= 1
            theme[key] = round(float(value), 2) if ok else default
        elif key == "speeds":
            speeds = sorted(
                {float(s) for s in value if isinstance(s, int | float) and float(s) in SPEEDS}
                if isinstance(value, list)
                else set()
            )
            theme[key] = speeds if 1.0 in speeds else default
        elif key == "qualityLabels":
            labels = value if isinstance(value, dict) else {}
            theme[key] = {
                str(k): _text(v, 20)
                for k, v in list(labels.items())[:12]
                if str(k).isdigit() and _text(v, 20)
            }
        elif key in {"logoUrl", "logoLink"}:
            theme[key] = _https_url(value)
        elif key == "endScreen":
            end = value if isinstance(value, dict) else {}
            theme[key] = {
                "enabled": end.get("enabled") is True,
                "text": _text(end.get("text"), 120),
                "buttonLabel": _text(end.get("buttonLabel"), 40),
                "buttonUrl": _https_url(end.get("buttonUrl")),
            }
        else:  # pragma: no cover - every key above is handled
            theme[key] = default
    return theme


def _same(given: Any, clean: Any) -> bool:
    if isinstance(given, str) and isinstance(clean, str):
        return given.strip().lower() == clean.lower()
    if isinstance(given, list) and isinstance(clean, list):
        try:
            return sorted(float(v) for v in given) == clean
        except (TypeError, ValueError):
            return False
    return bool(given == clean)


def problems(options: Any) -> dict[str, str]:
    """Options the dashboard sent that ``normalize`` would have replaced, for form errors."""
    if not isinstance(options, dict):
        return {"options": "Send an object."}
    clean = normalize(options)
    out: dict[str, str] = {}
    for key, value in options.items():
        if key not in DEFAULT_THEME:
            out[key] = "Unknown option."
        elif not _same(value, clean[key]):
            out[key] = "Not a valid value."
    return out
