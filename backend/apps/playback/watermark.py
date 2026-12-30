"""Watermark layers: validation, the ``annotate`` format, and viewer variables.

A layer, as the player receives it (typed as ``WatermarkLayer`` in the player SDK):

    {"type": "moving" | "static", "text": str, "color": "#RRGGBB", "opacity": 0-1,
     "size": px at 720p, "interval": ms per position, "skip": ms hidden between positions,
     "x": 0-1, "y": 0-1}            # x and y for static layers only

The OTP API also accepts the widely used ``annotate`` shape: a JSON string or list of
``{"type": "rtext" | "text", "text", "alpha", "color": "0xRRGGBB", "size", "interval", "skip",
"x", "y"}`` with values as strings or numbers.

Variables in text: {name} {email} {userId} {ip} {date}. They are filled in when the playback
session starts, so a leaked screen recording names the viewer it was made from.
"""

from __future__ import annotations

import json
import re
from datetime import UTC, datetime
from typing import Any

MAX_LAYERS = 5
MAX_TEXT = 200
VARIABLES = ("name", "email", "userId", "ip", "date")
_COLOR = re.compile(r"^(?:#|0x)?([0-9a-fA-F]{6})$")
_VARIABLE = re.compile(r"\{(name|email|userId|ip|date)\}")


class WatermarkError(ValueError):
    pass


def _number(value: Any, label: str, low: float, high: float, default: float) -> float:
    if value is None or value == "":
        return default
    try:
        number = float(value)
    except (TypeError, ValueError) as exc:
        raise WatermarkError(f"{label} must be a number.") from exc
    if not low <= number <= high:
        raise WatermarkError(f"{label} must be between {low:g} and {high:g}.")
    return number


def _layer(raw: Any, index: int) -> dict[str, Any]:
    if not isinstance(raw, dict):
        raise WatermarkError(f"Layer {index} must be an object.")
    kind = str(raw.get("type", "moving")).lower()
    kind = {"rtext": "moving", "text": "static"}.get(kind, kind)
    if kind not in {"moving", "static"}:
        raise WatermarkError(f"Layer {index}: type must be moving or static.")
    text = str(raw.get("text", "")).strip()
    if not text:
        raise WatermarkError(f"Layer {index} needs some text.")
    if len(text) > MAX_TEXT:
        raise WatermarkError(f"Layer {index}: text can be up to {MAX_TEXT} characters.")
    color_match = _COLOR.match(str(raw.get("color", "#FFFFFF")).strip())
    if not color_match:
        raise WatermarkError(f"Layer {index}: color must look like #FF0000.")
    opacity = raw.get("opacity", raw.get("alpha"))
    layer: dict[str, Any] = {
        "type": kind,
        "text": text,
        "color": f"#{color_match.group(1).upper()}",
        "opacity": round(_number(opacity, f"Layer {index}: opacity", 0.05, 1, 0.6), 2),
        "size": int(_number(raw.get("size"), f"Layer {index}: size", 8, 72, 16)),
    }
    if kind == "moving":
        layer["interval"] = int(
            _number(raw.get("interval"), f"Layer {index}: interval", 1000, 60000, 5000)
        )
        layer["skip"] = int(_number(raw.get("skip"), f"Layer {index}: skip", 0, 60000, 0))
    else:
        layer["x"] = round(_number(raw.get("x"), f"Layer {index}: x", 0, 1, 0.05), 3)
        layer["y"] = round(_number(raw.get("y"), f"Layer {index}: y", 0, 1, 0.05), 3)
    return layer


def for_viewer(*, email: str = "", name: str = "", user_id: str = "") -> list[dict[str, Any]]:
    """The watermark of a link made for one viewer when the caller did not ask for one."""
    known = {"email": email, "name": name, "userId": user_id}
    for variable, value in known.items():
        if value.strip():
            return parse([{"type": "moving", "text": f"{{{variable}}}"}])
    return []


def parse(value: Any) -> list[dict[str, Any]]:
    """Normalized layers from a list or a JSON string. Raises WatermarkError."""
    if value is None or value == "" or value == []:
        return []
    if isinstance(value, str):
        try:
            value = json.loads(value)
        except json.JSONDecodeError as exc:
            raise WatermarkError("Watermark must be valid JSON.") from exc
    if isinstance(value, dict):
        value = [value]
    if not isinstance(value, list):
        raise WatermarkError("Watermark must be a list of layers.")
    if len(value) > MAX_LAYERS:
        raise WatermarkError(f"Up to {MAX_LAYERS} watermark layers.")
    return [_layer(raw, i) for i, raw in enumerate(value, start=1)]


def resolve(layers: list[dict[str, Any]], viewer: dict[str, str | None]) -> list[dict[str, Any]]:
    """Fill in the viewer variables. Unknown values become empty, never the placeholder."""
    values = {
        "name": viewer.get("name") or "",
        "email": viewer.get("email") or "",
        "userId": viewer.get("userId") or "",
        "ip": viewer.get("ip") or "",
        "date": datetime.now(UTC).strftime("%Y-%m-%d"),
    }
    out = []
    for layer in layers:
        text = _VARIABLE.sub(lambda m: values[m.group(1)], layer["text"]).strip()
        if text:
            out.append({**layer, "text": text[:MAX_TEXT]})
    return out
