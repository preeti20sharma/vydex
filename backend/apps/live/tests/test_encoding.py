"""Pure live helpers: keys, ingest URLs, probe parsing, the ladder, the FFmpeg command, playlists
and the recording's segment handling."""

from __future__ import annotations

import os

import pytest

from apps.live import encoding


def test_stream_keys_are_random_hashed_and_masked() -> None:
    first, second = encoding.new_stream_key(), encoding.new_stream_key()
    assert first.startswith("lsk_")
    assert first != second
    assert len(first) >= 32
    assert encoding.key_hash(first) == encoding.key_hash(first)
    assert encoding.key_hash(first) != encoding.key_hash(second)
    assert len(encoding.key_hint(first)) == 4
    assert first.endswith(encoding.key_hint(first))
    assert encoding.masked_key("abcd") == "lsk_****abcd"


def test_ingest_urls_for_rtmp_and_srt() -> None:
    ingest = encoding.ingest(
        "rtmp://live.example.com:1935/live", "srt://live.example.com:8890", "a" * 32, "lsk_secret"
    )
    data = ingest.as_dict()
    assert data["rtmp"]["server"] == "rtmp://live.example.com:1935/live"
    assert data["rtmp"]["streamKey"] == f"{'a' * 32}?key=lsk_secret"
    assert data["rtmp"]["url"] == f"rtmp://live.example.com:1935/live/{'a' * 32}?key=lsk_secret"
    assert data["srt"]["url"].startswith("srt://live.example.com:8890?streamid=publish:live/")
    assert f"live/{'a' * 32}" in data["srt"]["url"]
    assert "lsk_secret" in data["srt"]["url"]


def test_parse_probe_reads_size_rate_codecs_and_keyframes() -> None:
    video = {
        "streams": [
            {
                "codec_type": "video",
                "codec_name": "h264",
                "width": 1280,
                "height": 720,
                "avg_frame_rate": "30000/1001",
            }
        ],
        "packets": [
            {"pts_time": "0.0", "flags": "K_"},
            {"pts_time": "0.5", "flags": "__"},
            {"pts_time": "2.0", "flags": "K_"},
            {"pts_time": "4.0", "flags": "K_"},
        ],
    }
    info = encoding.parse_probe(video, {"streams": [{"codec_type": "audio", "codec_name": "aac"}]})
    assert (info.width, info.height, info.fps) == (1280, 720, 29.97)
    assert info.has_audio
    assert info.audio_codec == "aac"
    assert info.keyframe_interval == 2.0
    assert encoding.parse_probe(video, None).has_audio is False
    with pytest.raises(ValueError, match="not sending video"):
        encoding.parse_probe({"streams": []}, None)


def test_ladder_never_upscales() -> None:
    assert [r.name for r in encoding.ladder(1920, 1080)] == ["1080p", "720p", "480p", "360p"]
    assert [r.name for r in encoding.ladder(1280, 720)] == ["720p", "480p", "360p"]
    small = encoding.ladder(426, 240)
    assert len(small) == 1
    assert small[0].height <= 240
    portrait = encoding.ladder(1080, 1920)
    assert all(r.width % 2 == 0 and r.height % 2 == 0 for r in portrait)


def test_segment_length_and_playlist_window() -> None:
    assert encoding.segment_seconds("low") == 1
    assert encoding.segment_seconds("normal") == 4
    assert encoding.playlist_size(4, dvr_enabled=True, dvr_window=1800) == 450
    assert encoding.playlist_size(4, dvr_enabled=False, dvr_window=1800) < 10
    assert encoding.start_number(1) == 0
    assert encoding.start_number(3) == 2 * encoding.RUN_STRIDE


def test_transcode_command_is_an_encrypted_fmp4_ladder() -> None:
    renditions = encoding.ladder(1920, 1080)
    cmd = encoding.transcode_command(
        "ffmpeg",
        "rtsp://localhost:8554/live/x",
        "/work",
        renditions,
        has_audio=True,
        seconds=1,
        list_size=60,
        run=2,
        low_latency=True,
    )
    text = " ".join(cmd)
    assert cmd[0] == "ffmpeg"
    assert "rtsp://localhost:8554/live/x" in cmd
    assert "split=4" in text
    assert "-hls_key_info_file" not in cmd  # FFmpeg can't encrypt fMP4: the transcoder does
    assert cmd.count("fmp4") == 4
    assert "init_2.mp4" in cmd
    assert str(encoding.RUN_STRIDE) in cmd  # run 2 starts numbering after run 1's range
    assert "zerolatency" in cmd
    assert "/work/hls/1080p/index.m3u8" in cmd
    assert "/work/hls/360p/seg_%08d.m4s" in cmd
    no_audio = encoding.transcode_command(
        "ffmpeg", "in", "/w", renditions[:1], has_audio=False, seconds=4, list_size=8,
        run=1, low_latency=False,
    )  # fmt: skip
    assert "0:a:0" not in no_audio
    assert "zerolatency" not in no_audio
    assert "split" not in " ".join(no_audio)
    # RTSP from MediaMTX: TCP and the demuxer's own timeout; anything else: the generic one.
    assert cmd[cmd.index("-rtsp_transport") + 1] == "tcp"
    assert cmd[cmd.index("-timeout") + 1] == "15000000"
    assert "-rw_timeout" not in cmd
    assert no_audio[no_audio.index("-rw_timeout") + 1] == "15000000"
    assert "-rtsp_transport" not in no_audio


def test_probe_commands_read_rtsp_over_tcp() -> None:
    for command in (encoding.probe_command, encoding.audio_probe_command):
        rtsp = command("ffprobe", "rtsp://127.0.0.1:8554/live/x")
        assert rtsp[rtsp.index("-rtsp_transport") + 1] == "tcp"
        assert rtsp[rtsp.index("-timeout") + 1] == "10000000"
        assert "-rw_timeout" not in rtsp
        assert "-rw_timeout" in command("ffprobe", "clip.mp4")


def test_add_segment_key_declares_the_key_after_each_init_segment() -> None:
    text = (
        '#EXTM3U\n#EXT-X-VERSION:7\n#EXT-X-MAP:URI="init_1.mp4"\n#EXTINF:4.0,\nseg_00000000.m4s\n'
        '#EXT-X-DISCONTINUITY\n#EXT-X-MAP:URI="init_2.mp4"\n#EXTINF:4.0,\nseg_01000000.m4s\n'
    )
    keyed = encoding.add_segment_key(text, "https://lic/k", "ab" * 16)
    tag = f'#EXT-X-KEY:METHOD=AES-128,URI="https://lic/k",IV=0x{"ab" * 16}'
    lines = keyed.splitlines()
    assert lines.count(tag) == 2
    assert lines[lines.index('#EXT-X-MAP:URI="init_1.mp4"') + 1] == tag
    assert lines[lines.index('#EXT-X-MAP:URI="init_2.mp4"') + 1] == tag
    assert keyed.endswith("seg_01000000.m4s\n")
    assert encoding.add_segment_key(keyed, "https://lic/k", "ab" * 16) == keyed  # idempotent
    assert encoding.playlist_references(keyed) == encoding.playlist_references(text)
    assert encoding.is_init_segment("init_3.mp4")
    assert not encoding.is_init_segment("seg_00000000.m4s")


def test_master_playlist_lists_every_rendition() -> None:
    renditions = encoding.ladder(1280, 720)
    master = encoding.master_playlist(renditions, has_audio=True)
    assert master.startswith("#EXTM3U\n#EXT-X-VERSION:7")
    for r in renditions:
        assert f"{r.name}/index.m3u8" in master
        assert f"RESOLUTION={r.width}x{r.height}" in master
    assert "mp4a.40.2" in master
    assert "mp4a" not in encoding.master_playlist(renditions, has_audio=False)


def test_playlist_references_and_safe_names() -> None:
    text = (
        '#EXTM3U\n#EXT-X-MAP:URI="init_1.mp4"\n'
        '#EXT-X-KEY:METHOD=AES-128,URI="https://lic/k"\n#EXTINF:4,\nseg_00000001.m4s\n'
    )
    assert encoding.playlist_references(text) == ["init_1.mp4", "seg_00000001.m4s"]
    assert encoding.safe_name("seg_00000001.m4s")
    assert not encoding.safe_name("../secret")
    assert not encoding.safe_name("https://evil/x")


def test_recording_parts_group_by_run_in_order() -> None:
    names = [
        "index.m3u8",
        "init_1.mp4",
        "seg_00000002.m4s",
        "seg_00000000.m4s",
        "seg_00000001.m4s",
        "init_2.mp4",
        f"seg_{encoding.RUN_STRIDE + 1:08d}.m4s",
        f"seg_{encoding.RUN_STRIDE:08d}.m4s",
        f"seg_{2 * encoding.RUN_STRIDE:08d}.m4s",  # run 3 never wrote an init: skipped
    ]
    parts = encoding.recording_parts(names)
    assert parts == [
        ("init_1.mp4", ["seg_00000000.m4s", "seg_00000001.m4s", "seg_00000002.m4s"]),
        ("init_2.mp4", [f"seg_{encoding.RUN_STRIDE:08d}.m4s", f"seg_{encoding.RUN_STRIDE + 1:08d}.m4s"]),
    ]  # fmt: skip


def test_segment_encryption_round_trip() -> None:
    key, iv = os.urandom(16), os.urandom(16).hex()
    clear = b"\x00\x00\x00\x18styp" + os.urandom(1000)
    encrypted = encoding.encrypt_segment(clear, key, iv)
    assert encrypted != clear
    assert len(encrypted) % 16 == 0
    assert encoding.is_encrypted_part(encrypted)
    assert encoding.decrypt_segment(encrypted, key, iv) == clear
    assert not encoding.is_encrypted_part(b"\x00\x00\x00\x20ftypiso6")
    with pytest.raises(ValueError, match="multiple of 16"):
        encoding.decrypt_segment(b"short", key, iv)


def test_remux_command_and_done_marker() -> None:
    single = encoding.remux_command("ffmpeg", ["/w/p0.mp4"], "/w/list.txt", "/w/out.mp4")
    assert single[-1] == "/w/out.mp4"
    assert "/w/p0.mp4" in single
    assert "concat" not in single
    joined = encoding.remux_command("ffmpeg", ["/w/a.mp4", "/w/b.mp4"], "/w/list.txt", "/w/o.mp4")
    assert "concat" in joined
    assert "/w/list.txt" in joined
    assert "copy" in joined
    assert encoding.concat_list(["/w/a.mp4", "/w/b.mp4"]) == "file '/w/a.mp4'\nfile '/w/b.mp4'\n"
    assert encoding.done_marker(3) == "hls/_done_3"
