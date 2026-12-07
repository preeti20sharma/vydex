"""Pure functions behind the pipeline: probe parsing, the bitrate ladder, FFmpeg and Shaka Packager
command lines, progress parsing and the seek-preview index. No I/O here, so all of it is unit tested
without the binaries.

Packages, "Encrypted" tier (no DRM provider configured):
  HLS   MPEG-TS segments, AES-128 full-segment encryption (FFmpeg's HLS muxer). Plays in Safari
        natively and everywhere else through Shaka Player.
  DASH  CMAF fMP4 segments, CENC with a raw key, signalled as ClearKey (Shaka Packager).

Packages, "DRM" tier (a DRM provider supplies the keys, ``apps.license.providers``):
  DASH  CMAF fMP4, ``cenc`` scheme, Widevine and PlayReady PSSH (``drm_dash_package_command``).
  HLS   CMAF fMP4, ``cbcs`` scheme, FairPlay ``skd://`` key URI (``fairplay_hls_package_command``).

Each package has its own content key.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any

SEGMENT_SECONDS = 4
KEYFRAME_SECONDS = 2  # segments always start on a keyframe
AUDIO_BITRATE = 128_000


@dataclass(frozen=True)
class Rung:
    """One step of the H.264 ladder. ``short_side`` is the height of a landscape video."""

    short_side: int
    bitrate: int  # bits per second
    maxrate: int

    @property
    def name(self) -> str:
        return f"{self.short_side}p"


LADDER: tuple[Rung, ...] = (
    Rung(240, 400_000, 600_000),
    Rung(360, 800_000, 1_200_000),
    Rung(480, 1_400_000, 2_100_000),
    Rung(720, 2_800_000, 4_200_000),
    Rung(1080, 5_000_000, 7_500_000),
    Rung(1440, 9_000_000, 13_500_000),
    Rung(2160, 16_000_000, 24_000_000),
)


# ----------------------------------------------------------------------------- probe


class UnsupportedSource(ValueError):
    """The file has no decodable video stream."""


@dataclass(frozen=True)
class ProbeResult:
    duration: float
    width: int
    height: int
    fps: float
    video_codec: str
    audio_codec: str
    has_audio: bool
    rotation: int = 0

    @property
    def display_size(self) -> tuple[int, int]:
        """Width and height as shown, after rotation metadata."""
        if abs(self.rotation) % 180 == 90:
            return self.height, self.width
        return self.width, self.height


def _fraction(value: str | None) -> float:
    if not value or value in {"0/0", "N/A"}:
        return 0.0
    if "/" in value:
        num, den = value.split("/", 1)
        return float(num) / float(den) if float(den) else 0.0
    return float(value)


def parse_probe(data: dict[str, Any]) -> ProbeResult:
    """Parse ``ffprobe -print_format json -show_format -show_streams`` output."""
    streams = data.get("streams") or []
    video = next(
        (
            s
            for s in streams
            if s.get("codec_type") == "video"
            and not (s.get("disposition") or {}).get("attached_pic")
        ),
        None,
    )
    if video is None or not video.get("width") or not video.get("height"):
        raise UnsupportedSource("No video stream found in this file.")
    audio = next((s for s in streams if s.get("codec_type") == "audio"), None)
    duration = float((data.get("format") or {}).get("duration") or video.get("duration") or 0)
    if duration <= 0:
        raise UnsupportedSource("Could not read the length of this video.")
    rotation = 0
    for side in video.get("side_data_list") or []:
        if "rotation" in side:
            rotation = int(side["rotation"])
    if not rotation and (video.get("tags") or {}).get("rotate"):
        rotation = int(video["tags"]["rotate"])
    fps = _fraction(video.get("avg_frame_rate")) or _fraction(video.get("r_frame_rate")) or 30.0
    return ProbeResult(
        duration=duration,
        width=int(video["width"]),
        height=int(video["height"]),
        fps=round(fps, 3),
        video_codec=str(video.get("codec_name") or ""),
        audio_codec=str(audio.get("codec_name") or "") if audio else "",
        has_audio=audio is not None,
        rotation=rotation,
    )


# ----------------------------------------------------------------------------- ladder


@dataclass(frozen=True)
class Target:
    rung: Rung
    width: int
    height: int


def _even(n: float) -> int:
    return max(2, round(n / 2) * 2)


def ladder_for(probe: ProbeResult) -> list[Target]:
    """Every rung up to the source's short side; small sources get one rung at their own size."""
    w, h = probe.display_size
    short = min(w, h)
    rungs = [r for r in LADDER if r.short_side <= short]
    if not rungs:
        rungs = [Rung(_even(short), LADDER[0].bitrate, LADDER[0].maxrate)]
    targets = []
    for rung in rungs:
        scale = rung.short_side / short
        targets.append(Target(rung, _even(w * scale), _even(h * scale)))
    return targets


# ----------------------------------------------------------------------------- ffmpeg


def probe_command(ffprobe: str, source: str) -> list[str]:
    return [
        ffprobe,
        "-v",
        "error",
        "-print_format",
        "json",
        "-show_format",
        "-show_streams",
        source,
    ]


def _input(source: str) -> list[str]:
    """``-i source``, with reconnects when FFmpeg reads a presigned URL rather than a local file."""
    if source.startswith(("http://", "https://")):
        return [
            "-reconnect",
            "1",
            "-reconnect_on_network_error",
            "1",
            "-reconnect_delay_max",
            "10",
            "-i",
            source,
        ]
    return ["-i", source]


def _x264(target: Target, mode: str) -> list[str]:
    rate = (
        ["-crf", "21", "-maxrate", str(target.rung.maxrate)]
        if mode == "crf"
        else ["-b:v", str(target.rung.bitrate), "-maxrate", str(target.rung.maxrate)]
    )
    return [
        "-c:v",
        "libx264",
        "-preset",
        "medium",
        "-profile:v",
        "high",
        "-pix_fmt",
        "yuv420p",
        "-vf",
        f"scale={target.width}:{target.height}:flags=lanczos",
        *rate,
        "-bufsize",
        str(target.rung.maxrate * 2),
        "-force_key_frames",
        f"expr:gte(t,n_forced*{KEYFRAME_SECONDS})",
        "-sc_threshold",
        "0",
    ]


def transcode_commands(
    ffmpeg: str, source: str, target: Target, output: str, passlog: str, mode: str = "two_pass"
) -> list[list[str]]:
    """One command (CRF) or two (two-pass VOD). Video only; audio is a separate output."""
    head = [ffmpeg, "-hide_banner", "-nostats", "-y", "-progress", "pipe:1", *_input(source)]
    head += ["-map", "0:v:0", "-an", "-sn", "-dn"]
    if mode == "crf":
        return [[*head, *_x264(target, mode), "-movflags", "+faststart", output]]
    first = [*head, *_x264(target, mode), "-pass", "1", "-passlogfile", passlog, "-f", "null"]
    first.append("NUL" if ffmpeg.lower().endswith(".exe") else "/dev/null")
    second = [*head, *_x264(target, mode), "-pass", "2", "-passlogfile", passlog]
    second += ["-movflags", "+faststart", output]
    return [first, second]


def audio_command(ffmpeg: str, source: str, output: str) -> list[str]:
    return [
        ffmpeg,
        "-hide_banner",
        "-nostats",
        "-y",
        "-progress",
        "pipe:1",
        *_input(source),
        "-map",
        "0:a:0",
        "-vn",
        "-sn",
        "-dn",
        "-c:a",
        "aac",
        "-b:a",
        str(AUDIO_BITRATE),
        "-ac",
        "2",
        "-ar",
        "48000",
        "-movflags",
        "+faststart",
        output,
    ]


def poster_command(ffmpeg: str, source: str, at: float, width: int, output: str) -> list[str]:
    return [
        ffmpeg,
        "-hide_banner",
        "-nostats",
        "-y",
        "-ss",
        f"{max(0.0, at):.3f}",
        *_input(source),
        "-frames:v",
        "1",
        "-vf",
        f"scale={width}:-2:flags=lanczos",
        "-q:v",
        "3",
        output,
    ]


@dataclass(frozen=True)
class SpritePlan:
    interval: float  # seconds between thumbnails
    count: int
    columns: int
    rows: int
    tile_width: int
    tile_height: int

    @property
    def per_sheet(self) -> int:
        return self.columns * self.rows

    @property
    def sheets(self) -> int:
        return math.ceil(self.count / self.per_sheet)


def sprite_plan(duration: float, width: int, height: int, max_thumbs: int = 200) -> SpritePlan:
    interval = max(2.0, math.ceil(duration / max_thumbs))
    count = max(1, math.ceil(duration / interval))
    tile_w = 160
    tile_h = _even(tile_w * height / width) if width else 90
    return SpritePlan(interval, count, 10, 10, tile_w, tile_h)


def sprite_command(ffmpeg: str, source: str, plan: SpritePlan, output_pattern: str) -> list[str]:
    return [
        ffmpeg,
        "-hide_banner",
        "-nostats",
        "-y",
        *_input(source),
        "-vf",
        f"fps=1/{plan.interval:g},scale={plan.tile_width}:{plan.tile_height},"
        f"tile={plan.columns}x{plan.rows}",
        "-q:v",
        "4",
        "-an",
        output_pattern,
    ]


def _vtt_time(seconds: float) -> str:
    ms = round(seconds * 1000)
    h, rem = divmod(ms, 3_600_000)
    m, rem = divmod(rem, 60_000)
    s, ms = divmod(rem, 1000)
    return f"{h:02d}:{m:02d}:{s:02d}.{ms:03d}"


def sprite_vtt(plan: SpritePlan, duration: float, sheet_names: list[str]) -> str:
    """WebVTT index: one cue per thumbnail pointing at ``sheet#xywh=x,y,w,h``."""
    lines = ["WEBVTT", ""]
    for i in range(plan.count):
        start = i * plan.interval
        end = min(duration, start + plan.interval)
        sheet, pos = divmod(i, plan.per_sheet)
        if sheet >= len(sheet_names):
            break
        row, col = divmod(pos, plan.columns)
        x, y = col * plan.tile_width, row * plan.tile_height
        lines += [
            f"{_vtt_time(start)} --> {_vtt_time(end)}",
            f"{sheet_names[sheet]}#xywh={x},{y},{plan.tile_width},{plan.tile_height}",
            "",
        ]
    return "\n".join(lines)


def hls_rendition_command(
    ffmpeg: str,
    video: str,
    audio: str | None,
    key_info: str,
    out_dir: str,
) -> list[str]:
    """Remux one rendition (plus audio) into AES-128-encrypted TS segments and a media playlist."""
    cmd = [ffmpeg, "-hide_banner", "-nostats", "-y", "-i", video]
    if audio:
        cmd += ["-i", audio, "-map", "0:v:0", "-map", "1:a:0"]
    else:
        cmd += ["-map", "0:v:0"]
    return [
        *cmd,
        "-c",
        "copy",
        "-f",
        "hls",
        "-hls_time",
        str(SEGMENT_SECONDS),
        "-hls_playlist_type",
        "vod",
        "-hls_segment_type",
        "mpegts",
        "-hls_key_info_file",
        key_info,
        "-hls_segment_filename",
        f"{out_dir}/seg_%05d.ts",
        f"{out_dir}/index.m3u8",
    ]


def hls_key_info(key_uri: str, key_path: str, iv_hex: str) -> str:
    """FFmpeg's ``-hls_key_info_file`` format: URI in the playlist, local key file, IV."""
    return f"{key_uri}\n{key_path}\n{iv_hex}\n"


@dataclass(frozen=True)
class HlsVariant:
    target: Target
    playlist: str  # relative to the master playlist


def hls_master(variants: list[HlsVariant], has_audio: bool) -> str:
    lines = ["#EXTM3U", "#EXT-X-VERSION:3", "#EXT-X-INDEPENDENT-SEGMENTS"]
    for v in sorted(variants, key=lambda v: v.target.rung.bitrate):
        bandwidth = v.target.rung.maxrate + (AUDIO_BITRATE if has_audio else 0)
        average = v.target.rung.bitrate + (AUDIO_BITRATE if has_audio else 0)
        codecs = "avc1.640028,mp4a.40.2" if has_audio else "avc1.640028"
        lines.append(
            f"#EXT-X-STREAM-INF:BANDWIDTH={bandwidth},AVERAGE-BANDWIDTH={average},"
            f'RESOLUTION={v.target.width}x{v.target.height},CODECS="{codecs}"'
        )
        lines.append(v.playlist)
    return "\n".join(lines) + "\n"


def dash_package_command(
    packager: str,
    videos: list[tuple[Target, str]],
    audio: str | None,
    out_dir: str,
    kid_hex: str,
    key_hex: str,
) -> list[str]:
    """Shaka Packager: CMAF fMP4 segments + MPD, CENC-encrypted with one raw key (ClearKey)."""
    streams = [
        f"in={path},stream=video,init_segment={out_dir}/{t.rung.name}/init.mp4,"
        f"segment_template={out_dir}/{t.rung.name}/$Number$.m4s"
        for t, path in videos
    ]
    if audio:
        streams.append(
            f"in={audio},stream=audio,init_segment={out_dir}/audio/init.mp4,"
            f"segment_template={out_dir}/audio/$Number$.m4s"
        )
    return [
        packager,
        *streams,
        "--segment_duration",
        str(SEGMENT_SECONDS),
        "--enable_raw_key_encryption",
        "--keys",
        f"label=:key_id={kid_hex}:key={key_hex}",
        "--protection_scheme",
        "cenc",
        "--protection_systems",
        "CommonSystem",
        "--clear_lead",
        "0",
        # segment_template output is a "live" profile MPD; without this flag it is
        # type="dynamic", and players treat the video as a live stream (no duration, they start
        # at the end).
        "--generate_static_live_mpd",
        "--mpd_output",
        f"{out_dir}/manifest.mpd",
    ]


# ----------------------------------------------------------------------------- progress


def parse_progress(line: str, duration: float) -> float | None:
    """Fraction done (0-1) from one ``-progress`` line, or None if the line has no position."""
    key, _, value = line.strip().partition("=")
    if key not in {"out_time_us", "out_time_ms"} or not value or value == "N/A":
        return None
    try:
        seconds = int(value) / 1_000_000  # both keys are microseconds, despite the name
    except ValueError:
        return None
    if duration <= 0:
        return None
    return max(0.0, min(1.0, seconds / duration))


# ----------------------------------------------------------------------------- DRM packaging


@dataclass(frozen=True)
class DrmKey:
    """A provider's key for one package, as Shaka Packager's raw-key options need it."""

    kid_hex: str
    key_hex: str
    iv_hex: str = ""
    pssh_hex: str = ""  # concatenated PSSH boxes from the provider; empty = packager makes them
    key_uri: str = ""  # FairPlay ``skd://`` URI


def _raw_key(key: DrmKey) -> list[str]:
    return [
        "--enable_raw_key_encryption",
        "--keys",
        f"label=:key_id={key.kid_hex}:key={key.key_hex}",
    ]


def drm_dash_package_command(
    packager: str,
    videos: list[tuple[Target, str]],
    audio: str | None,
    out_dir: str,
    key: DrmKey,
) -> list[str]:
    """Shaka Packager: CMAF + MPD, ``cenc`` with the provider's key, Widevine and PlayReady.

    With the provider's PSSH boxes (``--pssh``) the MPD carries exactly what its license
    service expects; without them Shaka Packager writes its own Widevine and PlayReady boxes."""
    streams = [
        f"in={path},stream=video,init_segment={out_dir}/{t.rung.name}/init.mp4,"
        f"segment_template={out_dir}/{t.rung.name}/$Number$.m4s"
        for t, path in videos
    ]
    if audio:
        streams.append(
            f"in={audio},stream=audio,init_segment={out_dir}/audio/init.mp4,"
            f"segment_template={out_dir}/audio/$Number$.m4s"
        )
    signalling = (
        ["--pssh", key.pssh_hex] if key.pssh_hex else ["--protection_systems", "Widevine,PlayReady"]
    )
    return [
        packager,
        *streams,
        "--segment_duration",
        str(SEGMENT_SECONDS),
        *_raw_key(key),
        "--protection_scheme",
        "cenc",
        *signalling,
        "--clear_lead",
        "0",
        # segment_template output is a "live" profile MPD; without this flag it is
        # type="dynamic", and players treat the video as a live stream (no duration, they start
        # at the end).
        "--generate_static_live_mpd",
        "--mpd_output",
        f"{out_dir}/manifest.mpd",
    ]


def fairplay_hls_package_command(
    packager: str,
    videos: list[tuple[Target, str]],
    audio: str | None,
    out_dir: str,
    key: DrmKey,
) -> list[str]:
    """Shaka Packager: CMAF + HLS playlists, ``cbcs`` with the provider's key, signalled for
    FairPlay (``KEYFORMAT="com.apple.streamingkeydelivery"``, ``URI="skd://..."``).

    Writes ``{out_dir}/master.m3u8`` and ``{rung}/index.m3u8`` per rendition, so the media proxy
    and the session see the same layout as the AES-128 HLS package."""
    if not key.key_uri:
        raise ValueError("FairPlay packaging needs the provider's skd:// key URI.")
    streams = [
        f"in={path},stream=video,init_segment={out_dir}/{t.rung.name}/init.mp4,"
        f"segment_template={out_dir}/{t.rung.name}/$Number$.m4s,"
        f"playlist_name={t.rung.name}/index.m3u8"
        for t, path in videos
    ]
    if audio:
        streams.append(
            f"in={audio},stream=audio,init_segment={out_dir}/audio/init.mp4,"
            f"segment_template={out_dir}/audio/$Number$.m4s,"
            "playlist_name=audio/index.m3u8,hls_group_id=audio,hls_name=Audio"
        )
    iv = ["--iv", key.iv_hex] if key.iv_hex else []
    return [
        packager,
        *streams,
        "--segment_duration",
        str(SEGMENT_SECONDS),
        *_raw_key(key),
        *iv,
        "--protection_scheme",
        "cbcs",
        "--protection_systems",
        "FairPlay",
        "--hls_key_uri",
        key.key_uri,
        "--clear_lead",
        "0",
        "--hls_master_playlist_output",
        f"{out_dir}/master.m3u8",
    ]
