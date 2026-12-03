"""Caption files: parse SRT and WebVTT into cues, check cues, and write WebVTT.

A cue is ``{"start": float, "end": float, "text": str}`` in seconds. Styling, positioning and
regions in uploaded WebVTT are dropped: the player draws captions itself, styled by the player
profile, and the text is escaped so a caption can never inject markup.
"""

from __future__ import annotations

import html
import re
from typing import TypedDict


class Cue(TypedDict):
    start: float
    end: float
    text: str


class CaptionError(ValueError):
    pass


MAX_TEXT = 500
MAX_FILE_BYTES = 2 * 1024 * 1024
_TIME = re.compile(r"(?:(\d{1,3}):)?(\d{1,2}):(\d{2})[.,](\d{1,3})")
_ARROW = re.compile(rf"^\s*({_TIME.pattern})\s*-->\s*({_TIME.pattern})")
_TAG = re.compile(r"<[^>]{0,200}>")


def _seconds(match: re.Match[str], offset: int) -> float:
    h, m, s, ms = (match.group(offset + i) for i in range(4))
    return int(h or 0) * 3600 + int(m) * 60 + int(s) + int(ms.ljust(3, "0")) / 1000


def _clean_text(lines: list[str]) -> str:
    text = "\n".join(line.strip() for line in lines).strip()
    text = _TAG.sub("", text)  # <i>, <b>, <c.yellow>, <v Speaker>
    return html.unescape(text)[:MAX_TEXT]


def parse(data: bytes | str) -> list[Cue]:
    """Parse SRT or WebVTT (detected from the content)."""
    if isinstance(data, bytes):
        if len(data) > MAX_FILE_BYTES:
            raise CaptionError("Caption files can be up to 2 MB.")
        try:
            text = data.decode("utf-8-sig")
        except UnicodeDecodeError:
            text = data.decode("latin-1")
    else:
        text = data
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    cues: list[Cue] = []
    for block in re.split(r"\n\s*\n", text):
        lines = [line for line in block.split("\n") if line.strip()]
        timing = next((i for i, line in enumerate(lines) if "-->" in line), None)
        if timing is None:
            continue  # WEBVTT header, NOTE, STYLE, REGION or an SRT index on its own
        match = _ARROW.match(lines[timing])
        if not match:
            continue
        start = _seconds(match, 2)
        end = _seconds(match, 7)
        body = _clean_text(lines[timing + 1 :])
        if body and end > start:
            cues.append({"start": round(start, 3), "end": round(end, 3), "text": body})
    if not cues:
        raise CaptionError("No captions found. Upload an SRT or WebVTT file.")
    return validate(cues)


def validate(
    cues: list[Cue], *, duration: float | None = None, max_cues: int = 20_000
) -> list[Cue]:
    """Sorted, bounded, well-formed cues. Raises CaptionError with a message for people."""
    if len(cues) > max_cues:
        raise CaptionError(f"A track can have up to {max_cues:,} captions.")
    clean: list[Cue] = []
    for i, cue in enumerate(cues, start=1):
        try:
            start = float(cue["start"])
            end = float(cue["end"])
            text = str(cue["text"]).strip()
        except (KeyError, TypeError, ValueError) as exc:
            raise CaptionError(f"Caption {i} needs a start, an end and some text.") from exc
        if not text:
            raise CaptionError(f"Caption {i} has no text.")
        if len(text) > MAX_TEXT:
            raise CaptionError(f"Caption {i} is longer than {MAX_TEXT} characters.")
        if start < 0 or end <= start:
            raise CaptionError(f"Caption {i} must end after it starts.")
        if duration and start >= duration + 1:
            raise CaptionError(f"Caption {i} starts after the video ends.")
        clean.append({"start": round(start, 3), "end": round(end, 3), "text": text})
    clean.sort(key=lambda c: (c["start"], c["end"]))
    return clean


def _stamp(seconds: float) -> str:
    ms = round(seconds * 1000)
    h, ms = divmod(ms, 3_600_000)
    m, ms = divmod(ms, 60_000)
    s, ms = divmod(ms, 1000)
    return f"{h:02d}:{m:02d}:{s:02d}.{ms:03d}"


def to_vtt(cues: list[Cue]) -> str:
    out = ["WEBVTT", ""]
    for cue in cues:
        text = html.escape(cue["text"], quote=False).replace("-->", "--&gt;")
        out += [f"{_stamp(cue['start'])} --> {_stamp(cue['end'])}", text, ""]
    return "\n".join(out)
