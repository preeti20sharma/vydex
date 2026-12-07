"""The pure parts of the pipeline: probe parsing, ladder, commands, progress, sprite index."""

from __future__ import annotations

import pytest

from apps.videos import encoding
from apps.videos.encoding import ProbeResult, UnsupportedSource


def probe(width: int, height: int, rotation: int = 0, duration: float = 60.0) -> ProbeResult:
    return ProbeResult(duration, width, height, 30.0, "h264", "aac", True, rotation)


def test_parse_probe_reads_streams_rotation_and_skips_cover_art() -> None:
    result = encoding.parse_probe(
        {
            "format": {"duration": "12.5"},
            "streams": [
                {
                    "codec_type": "video",
                    "width": 600,
                    "height": 600,
                    "disposition": {"attached_pic": 1},
                },
                {
                    "codec_type": "video",
                    "codec_name": "hevc",
                    "width": 1920,
                    "height": 1080,
                    "avg_frame_rate": "30000/1001",
                    "side_data_list": [{"rotation": -90}],
                },
            ],
        }
    )
    assert result.video_codec == "hevc"
    assert result.fps == pytest.approx(29.97, abs=0.01)
    assert result.has_audio is False
    assert result.display_size == (1080, 1920)


@pytest.mark.parametrize(
    "data",
    [
        {"streams": [{"codec_type": "audio"}], "format": {"duration": "3"}},
        {"streams": [{"codec_type": "video", "width": 640, "height": 360}], "format": {}},
    ],
)
def test_parse_probe_rejects_files_without_playable_video(data: dict) -> None:
    with pytest.raises(UnsupportedSource):
        encoding.parse_probe(data)


def test_ladder_stops_at_the_source_size() -> None:
    names = [t.rung.name for t in encoding.ladder_for(probe(1920, 1080))]
    assert names == ["240p", "360p", "480p", "720p", "1080p"]
    top = encoding.ladder_for(probe(3840, 2160))[-1]
    assert (top.rung.name, top.width, top.height) == ("2160p", 3840, 2160)


def test_ladder_keeps_aspect_ratio_and_even_sizes() -> None:
    portrait = encoding.ladder_for(probe(1080, 1920))
    assert [(t.width, t.height) for t in portrait][-1] == (1080, 1920)
    assert (portrait[0].width, portrait[0].height) == (240, 426)
    rotated = encoding.ladder_for(probe(1920, 1080, rotation=90))
    assert rotated[-1].width < rotated[-1].height
    for target in encoding.ladder_for(probe(1280, 534)):
        assert target.width % 2 == 0
        assert target.height % 2 == 0


def test_tiny_source_gets_one_rendition_at_its_own_size() -> None:
    (only,) = encoding.ladder_for(probe(320, 180))
    assert (only.width, only.height) == (320, 180)


def test_two_pass_and_crf_commands() -> None:
    target = encoding.ladder_for(probe(1280, 720))[-1]
    first, second = encoding.transcode_commands(
        "ffmpeg", "https://s3/src", target, "out.mp4", "log"
    )
    assert first[first.index("-pass") + 1] == "1"
    assert first[-1] == "/dev/null"
    assert second[second.index("-pass") + 1] == "2"
    assert second[-1] == "out.mp4"
    assert "-reconnect" in first
    assert second[second.index("-b:v") + 1] == "2800000"
    assert "expr:gte(t,n_forced*2)" in second
    assert "scale=1280:720:flags=lanczos" in second
    (crf,) = encoding.transcode_commands("ffmpeg.exe", "in.mov", target, "o.mp4", "l", mode="crf")
    assert "-crf" in crf
    assert "-pass" not in crf
    assert "-reconnect" not in crf


def test_hls_and_dash_commands() -> None:
    targets = encoding.ladder_for(probe(1280, 720))
    hls = encoding.hls_rendition_command("ffmpeg", "v.mp4", "a.mp4", "key.info", "out/720p")
    assert hls[hls.index("-hls_key_info_file") + 1] == "key.info"
    assert hls[-1] == "out/720p/index.m3u8"
    assert "-c" in hls
    dash = encoding.dash_package_command(
        "packager",
        [(t, f"{t.rung.name}.mp4") for t in targets],
        "a.mp4",
        "out",
        "ab" * 16,
        "cd" * 16,
    )
    assert dash[dash.index("--protection_scheme") + 1] == "cenc"
    assert dash[dash.index("--keys") + 1] == f"label=:key_id={'ab' * 16}:key={'cd' * 16}"
    assert sum(1 for a in dash if a.startswith("in=")) == len(targets) + 1
    assert "--generate_static_live_mpd" in dash  # VOD: a static MPD with a duration


def test_master_playlist_lists_variants_by_bandwidth() -> None:
    targets = encoding.ladder_for(probe(1280, 720))
    master = encoding.hls_master(
        [encoding.HlsVariant(t, f"{t.rung.name}/index.m3u8") for t in reversed(targets)], True
    )
    lines = master.splitlines()
    assert lines[0] == "#EXTM3U"
    assert next(line for line in lines if line.endswith(".m3u8")) == "240p/index.m3u8"
    assert 'RESOLUTION=1280x720,CODECS="avc1.640028,mp4a.40.2"' in master


def test_key_info_file_format() -> None:
    assert encoding.hls_key_info("https://lic/k/1", "keys/k", "00" * 16) == (
        "https://lic/k/1\nkeys/k\n" + "00" * 16 + "\n"
    )


def test_progress_lines() -> None:
    assert encoding.parse_progress("out_time_us=5000000", 10) == 0.5
    assert encoding.parse_progress("out_time_ms=20000000\n", 10) == 1.0
    assert encoding.parse_progress("out_time_us=N/A", 10) is None
    assert encoding.parse_progress("frame=10", 10) is None


def test_sprite_plan_and_vtt() -> None:
    plan = encoding.sprite_plan(250.0, 1920, 1080)
    assert (plan.interval, plan.count, plan.tile_width, plan.tile_height) == (2.0, 125, 160, 90)
    assert plan.sheets == 2
    vtt = encoding.sprite_vtt(plan, 250.0, ["s1.jpg", "s2.jpg"])
    cues = vtt.split("\n\n")[1:]
    assert cues[0] == "00:00:00.000 --> 00:00:02.000\ns1.jpg#xywh=0,0,160,90"
    assert "00:00:22.000 --> 00:00:24.000\ns1.jpg#xywh=160,90,160,90" in vtt
    assert "s2.jpg#xywh=0,0,160,90" in vtt  # thumbnail 101 starts the second sheet
    long = encoding.sprite_plan(3 * 3600, 1280, 720)
    assert long.count <= 200


DRM = encoding.DrmKey(
    kid_hex="ab" * 16,
    key_hex="cd" * 16,
    iv_hex="ef" * 16,
    pssh_hex="00000020707373680000000001020304",
    key_uri="skd://vid-v1-hls",
)


def test_drm_dash_command_is_cenc_with_the_providers_pssh() -> None:
    targets = encoding.ladder_for(probe(1280, 720))
    videos = [(t, f"{t.rung.name}.mp4") for t in targets]
    dash = encoding.drm_dash_package_command("packager", videos, "a.mp4", "out", DRM)
    assert dash[0] == "packager"
    assert dash[dash.index("--protection_scheme") + 1] == "cenc"
    assert dash[dash.index("--keys") + 1] == f"label=:key_id={'ab' * 16}:key={'cd' * 16}"
    assert dash[dash.index("--pssh") + 1] == DRM.pssh_hex
    assert "--protection_systems" not in dash  # the provider's boxes, not the packager's
    assert "--enable_raw_key_encryption" in dash
    assert dash[dash.index("--mpd_output") + 1] == "out/manifest.mpd"
    assert dash[dash.index("--clear_lead") + 1] == "0"
    assert "--generate_static_live_mpd" in dash
    assert sum(1 for a in dash if a.startswith("in=")) == len(targets) + 1
    assert "CommonSystem" not in dash  # no ClearKey signalling on DRM packages

    # Without provider PSSH, Shaka Packager writes Widevine and PlayReady boxes itself.
    bare = encoding.drm_dash_package_command(
        "packager", videos, None, "out", encoding.DrmKey("ab" * 16, "cd" * 16)
    )
    assert bare[bare.index("--protection_systems") + 1] == "Widevine,PlayReady"
    assert "--pssh" not in bare
    assert sum(1 for a in bare if a.startswith("in=")) == len(targets)


def test_fairplay_hls_command_is_cbcs_with_an_skd_key_uri() -> None:
    targets = encoding.ladder_for(probe(1280, 720))
    videos = [(t, f"{t.rung.name}.mp4") for t in targets]
    hls = encoding.fairplay_hls_package_command("packager", videos, "a.mp4", "out", DRM)
    assert hls[hls.index("--protection_scheme") + 1] == "cbcs"
    assert hls[hls.index("--protection_systems") + 1] == "FairPlay"
    assert hls[hls.index("--hls_key_uri") + 1] == "skd://vid-v1-hls"
    assert hls[hls.index("--iv") + 1] == "ef" * 16
    assert hls[hls.index("--hls_master_playlist_output") + 1] == "out/master.m3u8"
    assert "--mpd_output" not in hls
    streams = [a for a in hls if a.startswith("in=")]
    assert streams[0].endswith(f"playlist_name={targets[0].rung.name}/index.m3u8")
    assert "hls_group_id=audio" in streams[-1]
    assert "playlist_name=audio/index.m3u8" in streams[-1]

    with pytest.raises(ValueError, match="skd"):
        encoding.fairplay_hls_package_command(
            "packager", videos, None, "out", encoding.DrmKey("ab" * 16, "cd" * 16)
        )
