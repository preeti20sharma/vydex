"""Pure functions behind live streaming: stream keys and ingest URLs, the ABR ladder, the FFmpeg
command the transcoder runs, playlists, and the pieces recording-to-VOD needs (segment order and
AES-128 decryption). No I/O, so all of it is unit tested without FFmpeg or MediaMTX.

Output layout under the session prefix (``live/{stream}/{session}/``)::

    hls/master.m3u8                     written by the transcoder (it knows the ladder)
    hls/{720p,…}/index.m3u8             FFmpeg's sliding-window media playlists
    hls/{720p,…}/init_{run}.mp4         fMP4 init segment (clear, as HLS requires)
    hls/{720p,…}/seg_{number}.m4s       fMP4 media segments, AES-128-CBC over the whole segment
                                        (by the transcoder: FFmpeg's HLS muxer refuses to
                                        encrypt fMP4, see ``add_segment_key``)
    hls/_done_{run}                     written last, when transcoder run {run} exits cleanly

``number`` starts at ``(run - 1) * RUN_STRIDE``: when MediaMTX restarts a crashed transcoder for
the same broadcast, the new run never overwrites the segments of the previous one, and the
playlist's media sequence keeps growing so players carry on.

Latency: FFmpeg's HLS muxer writes whole segments, not LL-HLS partial segments (``EXT-X-PART``).
``low`` uses 1-second segments and ``-tune zerolatency`` (about 3 to 6 seconds behind the
encoder); ``normal`` uses 4-second segments (about 12 to 20 seconds).
"""

from __future__ import annotations

import hashlib
import math
import re
import secrets
from dataclasses import dataclass
from typing import Any
from urllib.parse import quote

from apps.videos.encoding import AUDIO_BITRATE, LADDER, Rung

LIVE_RUNGS = (1080, 720, 480, 360)
SEGMENT_SECONDS = {"low": 1, "normal": 4}
LIVE_EDGE_WINDOW = 30  # seconds kept in the playlist when DVR is off
RUN_STRIDE = 1_000_000
KEY_PREFIX = "lsk_"
_SEGMENT = re.compile(r"^seg_(\d+)\.m4s$")
_INIT = re.compile(r"^init_(\d+)\.mp4$")


# ----------------------------------------------------------------------------- stream keys


def new_stream_key() -> str:
    return KEY_PREFIX + secrets.token_urlsafe(24)


def key_hash(key: str) -> str:
    return hashlib.sha256(key.encode()).hexdigest()


def key_hint(key: str) -> str:
    return key[-4:]


def masked_key(hint: str) -> str:
    return f"{KEY_PREFIX}****{hint}"


@dataclass(frozen=True)
class Ingest:
    """Where an encoder sends the stream. ``key`` is the real key, or the masked form."""

    rtmp_server: str
    rtmp_stream_key: str
    rtmp_url: str
    srt_url: str

    def as_dict(self) -> dict[str, Any]:
        return {
            "rtmp": {
                "server": self.rtmp_server,
                "streamKey": self.rtmp_stream_key,
                "url": self.rtmp_url,
            },
            "srt": {"url": self.srt_url},
        }


def ingest(rtmp_base: str, srt_base: str, public_id: str, key: str) -> Ingest:
    """OBS and vMix take the RTMP server and the stream key separately; the key carries the
    secret as a query parameter so the MediaMTX path stays the stream id. SRT puts the stream id
    and key in ``streamid`` (``publish:path:user:pass``)."""
    server = rtmp_base.rstrip("/")
    stream_key = f"{public_id}?key={quote(key, safe='*_-')}"
    srt = srt_base.rstrip("/").split("?", 1)[0]
    stream_id = f"publish:live/{public_id}:{public_id}:{key}"
    return Ingest(
        rtmp_server=server,
        rtmp_stream_key=stream_key,
        rtmp_url=f"{server}/{stream_key}",
        srt_url=f"{srt}?streamid={stream_id}&pkt_size=1316&latency=2000000",
    )


# ----------------------------------------------------------------------------- probe


@dataclass(frozen=True)
class SourceInfo:
    width: int
    height: int
    fps: float
    video_codec: str
    audio_codec: str
    has_audio: bool
    keyframe_interval: float | None = None

    def as_dict(self) -> dict[str, Any]:
        return {
            "width": self.width,
            "height": self.height,
            "fps": self.fps,
            "videoCodec": self.video_codec,
            "audioCodec": self.audio_codec,
            "hasAudio": self.has_audio,
            "keyframeInterval": self.keyframe_interval,
        }


def _rate(value: Any) -> float:
    text = str(value or "")
    if not text or text in {"0/0", "N/A"}:
        return 0.0
    if "/" in text:
        num, den = text.split("/", 1)
        try:
            return float(num) / float(den) if float(den) else 0.0
        except ValueError:
            return 0.0
    try:
        return float(text)
    except ValueError:
        return 0.0


def input_options(source: str, timeout_us: int) -> list[str]:
    """How to open the source. MediaMTX's RTSP output takes TCP only, and the RTSP demuxer has
    its own ``-timeout`` (FFmpeg 9.1 fails on ``-rw_timeout`` there, an option nothing consumes);
    other inputs (files in tests, URLs) use the generic ``-rw_timeout``."""
    if source.startswith(("rtsp://", "rtsps://")):
        return ["-rtsp_transport", "tcp", "-timeout", str(timeout_us)]
    return ["-rw_timeout", str(timeout_us)]


def probe_command(ffprobe: str, source: str, seconds: int = 6) -> list[str]:
    """Streams plus the first seconds of video packets (for the keyframe interval)."""
    return [
        ffprobe,
        "-v",
        "error",
        *input_options(source, 10_000_000),
        "-print_format",
        "json",
        "-show_streams",
        "-select_streams",
        "v:0",
        "-show_packets",
        "-show_entries",
        "packet=pts_time,flags:stream=codec_type,codec_name,width,height,avg_frame_rate,"
        "r_frame_rate",
        "-read_intervals",
        f"%+{seconds}",
        source,
    ]


def audio_probe_command(ffprobe: str, source: str) -> list[str]:
    return [
        ffprobe,
        "-v",
        "error",
        *input_options(source, 10_000_000),
        "-print_format",
        "json",
        "-show_streams",
        "-select_streams",
        "a:0",
        "-show_entries",
        "stream=codec_type,codec_name",
        source,
    ]


def keyframe_interval(packets: list[dict[str, Any]]) -> float | None:
    """Average seconds between keyframes in the packets ffprobe read, if it saw two or more."""
    times = []
    for packet in packets:
        if "K" in str(packet.get("flags", "")):
            try:
                times.append(float(packet["pts_time"]))
            except (KeyError, TypeError, ValueError):
                continue
    if len(times) < 2:
        return None
    return round((times[-1] - times[0]) / (len(times) - 1), 2)


def parse_probe(video: dict[str, Any], audio: dict[str, Any] | None) -> SourceInfo:
    stream = next((s for s in video.get("streams") or [] if s.get("codec_type") == "video"), None)
    if stream is None or not stream.get("width") or not stream.get("height"):
        raise ValueError("The encoder is not sending video.")
    audio_stream = next(
        (s for s in (audio or {}).get("streams") or [] if s.get("codec_type") == "audio"), None
    )
    fps = _rate(stream.get("avg_frame_rate")) or _rate(stream.get("r_frame_rate")) or 30.0
    return SourceInfo(
        width=int(stream["width"]),
        height=int(stream["height"]),
        fps=round(fps, 2),
        video_codec=str(stream.get("codec_name") or ""),
        audio_codec=str(audio_stream.get("codec_name") or "") if audio_stream else "",
        has_audio=audio_stream is not None,
        keyframe_interval=keyframe_interval(video.get("packets") or []),
    )


# ----------------------------------------------------------------------------- ladder


@dataclass(frozen=True)
class LiveRendition:
    name: str
    width: int
    height: int
    bitrate: int
    maxrate: int

    @property
    def bandwidth(self) -> int:
        return self.maxrate + AUDIO_BITRATE


def _even(n: float) -> int:
    return max(2, round(n / 2) * 2)


def ladder(width: int, height: int, allowed: tuple[int, ...] = LIVE_RUNGS) -> list[LiveRendition]:
    """1080p, 720p, 480p and 360p, highest first, none taller than the source. A source smaller
    than 360p gets one rendition at its own size."""
    short = max(2, min(width, height))
    rungs: list[Rung] = [r for r in LADDER if r.short_side in allowed and r.short_side <= short]
    if not rungs:
        base = next(r for r in LADDER if r.short_side == min(allowed))
        rungs = [Rung(_even(short), base.bitrate, base.maxrate)]
    out = []
    for rung in sorted(rungs, key=lambda r: -r.short_side):
        scale = rung.short_side / short
        out.append(
            LiveRendition(
                name=rung.name,
                width=_even(width * scale),
                height=_even(height * scale),
                bitrate=rung.bitrate,
                maxrate=rung.maxrate,
            )
        )
    return out


def segment_seconds(latency_mode: str) -> int:
    return SEGMENT_SECONDS.get(latency_mode, SEGMENT_SECONDS["normal"])


def playlist_size(seconds: int, dvr_enabled: bool, dvr_window: int) -> int:
    """Segments kept in each media playlist: the DVR window, or about 30 s of live edge."""
    window = dvr_window if dvr_enabled else LIVE_EDGE_WINDOW
    return max(3, math.ceil(max(window, 3 * seconds) / seconds))


def start_number(run: int) -> int:
    return max(0, run - 1) * RUN_STRIDE


def transcode_command(
    ffmpeg: str,
    source: str,
    out_dir: str,
    renditions: list[LiveRendition],
    *,
    has_audio: bool,
    seconds: int,
    list_size: int,
    run: int,
    low_latency: bool,
) -> list[str]:
    """One FFmpeg process: decode once, scale to every rendition, encode H.264 + AAC, and write an
    fMP4 HLS playlist per rendition. The segments come out clear: the transcoder encrypts each
    one before it leaves the machine (``encrypt_segment``, ``add_segment_key``)."""
    labels = "".join(f"[s{i}]" for i in range(len(renditions)))
    graph = [f"[0:v:0]split={len(renditions)}{labels}"] if len(renditions) > 1 else []
    for i, r in enumerate(renditions):
        src = f"[s{i}]" if len(renditions) > 1 else "[0:v:0]"
        graph.append(f"{src}scale={r.width}:{r.height}:flags=bicubic,format=yuv420p[v{i}]")
    cmd = [
        ffmpeg,
        "-hide_banner",
        "-nostats",
        "-loglevel",
        "warning",
        "-progress",
        "pipe:1",
        *input_options(source, 15_000_000),
        "-fflags",
        "+genpts",
        "-i",
        source,
        "-filter_complex",
        ";".join(graph),
    ]
    first = start_number(run)
    for i, r in enumerate(renditions):
        cmd += ["-map", f"[v{i}]"]
        if has_audio:
            cmd += ["-map", "0:a:0"]
        cmd += [
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            *(["-tune", "zerolatency"] if low_latency else []),
            "-profile:v",
            "high",
            "-b:v",
            str(r.bitrate),
            "-maxrate",
            str(r.maxrate),
            "-bufsize",
            str(r.maxrate if low_latency else r.maxrate * 2),
            "-force_key_frames",
            f"expr:gte(t,n_forced*{seconds})",
            "-sc_threshold",
            "0",
        ]
        if has_audio:
            cmd += ["-c:a", "aac", "-b:a", str(AUDIO_BITRATE), "-ac", "2", "-ar", "48000"]
        cmd += [
            "-f",
            "hls",
            "-hls_time",
            str(seconds),
            "-hls_list_size",
            str(list_size),
            "-hls_segment_type",
            "fmp4",
            "-hls_fmp4_init_filename",
            f"init_{run}.mp4",
            "-hls_flags",
            "delete_segments+independent_segments+program_date_time+temp_file",
            "-hls_delete_threshold",
            "5",
            "-start_number",
            str(first),
            "-hls_segment_filename",
            f"{out_dir}/hls/{r.name}/seg_%08d.m4s",
            f"{out_dir}/hls/{r.name}/index.m3u8",
        ]
    return cmd


def add_segment_key(text: str, key_uri: str, iv_hex: str) -> str:
    """Declare the session key in a media playlist FFmpeg wrote without one.

    FFmpeg's HLS muxer cannot encrypt fMP4 (every release, 5.x to 9.x, stops with "Encrypted fmp4
    not yet supported" when given ``-hls_key_info_file``), so the transcoder encrypts the
    segments itself, AES-128-CBC over the whole segment as HLS ``METHOD=AES-128`` defines, and
    adds the key tag here. It goes right after each ``EXT-X-MAP``: the init segments stay clear
    and every media segment after them uses the key, with the fixed IV."""
    tag = f'#EXT-X-KEY:METHOD=AES-128,URI="{key_uri}",IV=0x{iv_hex}'
    lines: list[str] = []
    for line in text.splitlines():
        if line.startswith("#EXT-X-KEY:"):
            continue
        lines.append(line)
        if line.startswith("#EXT-X-MAP:"):
            lines.append(tag)
    return "\n".join(lines) + ("\n" if text.endswith("\n") else "")


def is_init_segment(name: str) -> bool:
    return bool(_INIT.match(name))


def master_playlist(renditions: list[LiveRendition], has_audio: bool) -> str:
    lines = ["#EXTM3U", "#EXT-X-VERSION:7", "#EXT-X-INDEPENDENT-SEGMENTS"]
    for r in sorted(renditions, key=lambda r: r.bitrate):
        codecs = "avc1.64002a" if r.height > 720 or r.width > 1280 else "avc1.640028"
        if has_audio:
            codecs += ",mp4a.40.2"
        audio = AUDIO_BITRATE if has_audio else 0
        lines.append(
            f"#EXT-X-STREAM-INF:BANDWIDTH={r.maxrate + audio},"
            f"AVERAGE-BANDWIDTH={r.bitrate + audio},RESOLUTION={r.width}x{r.height},"
            f'CODECS="{codecs}"'
        )
        lines.append(f"{r.name}/index.m3u8")
    return "\n".join(lines) + "\n"


# ----------------------------------------------------------------------------- playlists


def playlist_references(text: str) -> list[str]:
    """Files a media playlist points at: the init segment (``EXT-X-MAP``) and the segments."""
    refs: list[str] = []
    for line in text.splitlines():
        line = line.strip()
        if line.startswith("#EXT-X-MAP:"):
            match = re.search(r'URI="([^"]+)"', line)
            if match:
                refs.append(match.group(1))
        elif line and not line.startswith("#"):
            refs.append(line)
    return refs


def safe_name(name: str) -> bool:
    """A plain file name in the rendition's folder (no paths, no URLs)."""
    return bool(re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{0,100}", name)) and ".." not in name


def segment_number(name: str) -> int | None:
    match = _SEGMENT.match(name)
    return int(match.group(1)) if match else None


def init_run(name: str) -> int | None:
    match = _INIT.match(name)
    return int(match.group(1)) if match else None


def run_of(number: int) -> int:
    return number // RUN_STRIDE + 1


def recording_parts(names: list[str]) -> list[tuple[str, list[str]]]:
    """Group a rendition's files into ``[(init file, [segments in order])]``, one per transcoder
    run that has both an init segment and media."""
    inits = {r: n for n in names if (r := init_run(n)) is not None}
    by_run: dict[int, list[tuple[int, str]]] = {}
    for name in names:
        number = segment_number(name)
        if number is not None:
            by_run.setdefault(run_of(number), []).append((number, name))
    return [
        (inits[run], [name for _, name in sorted(by_run[run])])
        for run in sorted(by_run)
        if run in inits
    ]


def decrypt_segment(data: bytes, key: bytes, iv_hex: str) -> bytes:
    """Undo HLS AES-128: AES-128-CBC over the whole segment with PKCS#7 padding."""
    from cryptography.hazmat.primitives import padding
    from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

    if len(data) % 16:
        raise ValueError("An encrypted segment's size must be a multiple of 16 bytes.")
    decryptor = Cipher(algorithms.AES(key), modes.CBC(bytes.fromhex(iv_hex))).decryptor()
    padded = decryptor.update(data) + decryptor.finalize()
    unpadder = padding.PKCS7(128).unpadder()
    return unpadder.update(padded) + unpadder.finalize()


def encrypt_segment(data: bytes, key: bytes, iv_hex: str) -> bytes:
    """HLS AES-128 for one media segment: AES-128-CBC over all of it with PKCS#7 padding. The
    transcoder applies it to every segment before upload."""
    from cryptography.hazmat.primitives import padding
    from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

    padder = padding.PKCS7(128).padder()
    padded = padder.update(data) + padder.finalize()
    encryptor = Cipher(algorithms.AES(key), modes.CBC(bytes.fromhex(iv_hex))).encryptor()
    return encryptor.update(padded) + encryptor.finalize()


def remux_command(ffmpeg: str, parts: list[str], concat_list: str, output: str) -> list[str]:
    """Join the decrypted fMP4 parts into one progressive MP4 without re-encoding."""
    head = [ffmpeg, "-hide_banner", "-nostats", "-loglevel", "error", "-y"]
    if len(parts) == 1:
        source = ["-i", parts[0]]
    else:
        source = ["-f", "concat", "-safe", "0", "-i", concat_list]
    return [*head, *source, "-map", "0", "-c", "copy", "-movflags", "+faststart", output]


def done_marker(run: int) -> str:
    """Written by transcoder run ``run`` after its last upload; the recording waits for the
    final run's marker. Under ``hls/`` but never referenced by a playlist."""
    return f"hls/_done_{run}"


def is_encrypted_part(data: bytes) -> bool:
    """Media segments are encrypted; an init segment is clear (it starts with an ``ftyp`` box)."""
    return not (len(data) >= 8 and data[4:8] == b"ftyp")


def concat_list(parts: list[str]) -> str:
    return "".join(f"file '{p}'\n" for p in parts)
