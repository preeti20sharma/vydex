"""The full stack on one Windows (or any) machine without Docker: ``scripts/native/start.ps1``.

Like ``local`` (SQLite in ``backend/db.sqlite3``, so the same demo logins; analytics in SQL;
the license endpoints inside the API), plus the services ``scripts/native/setup.ps1`` puts in
``.tools/``:

* Redis (the Windows build in ``.tools/redis``) for the cache, the websocket layer, and Celery's broker and results,
  so the dashboard gets pipeline progress and live events from the worker processes;
* Versity S3 Gateway for object storage (``vs-source`` and ``vs-media``, as with MinIO);
* FFmpeg, ffprobe and Shaka Packager for the video pipeline;
* MediaMTX for live ingest, with the transcoder started through ``workers.live runner``.

Every value can be overridden from the environment (or ``.env``).

    DJANGO_SETTINGS_MODULE=config.settings.native
"""

from pathlib import Path
from typing import Any, cast

from .local import *
from .local import REPO_ROOT, STORAGES, env


def _env(name: str, default: str) -> str:
    """The environment's value, or ``default`` when unset or empty (as in .env.example)."""
    return str(env(name, default="")) or default


TOOLS_DIR = Path(_env("VS_TOOLS_DIR", str(REPO_ROOT / ".tools")))


def _tool(name: str, relative: str) -> str:
    """A tool in ``.tools`` unless the environment names a path. A bare command name (``ffmpeg``,
    as in .env.example) is ignored: the point of this stack is not to need one on the PATH."""
    value = _env(name, "")
    if value and ("/" in value or "\\" in value):
        return value
    return str(TOOLS_DIR / relative)


# ----------------------------------------------------------------------------- Redis
REDIS_URL = _env("REDIS_URL", "redis://127.0.0.1:6379/0")
CACHES = {
    "default": {
        "BACKEND": "django_redis.cache.RedisCache",
        "LOCATION": REDIS_URL,
        "OPTIONS": {"CLIENT_CLASS": "django_redis.client.DefaultClient"},
        "KEY_PREFIX": "vs",
    }
}
SESSION_ENGINE = "django.contrib.sessions.backends.cached_db"
CHANNELS_REDIS_URL = _env("CHANNELS_REDIS_URL", "redis://127.0.0.1:6379/3")
CHANNEL_LAYERS = {
    "default": {
        "BACKEND": "channels_redis.core.RedisChannelLayer",
        "CONFIG": {"hosts": [CHANNELS_REDIS_URL], "capacity": 1500, "expiry": 30},
    }
}

# ----------------------------------------------------------------------------- Celery
CELERY_TASK_ALWAYS_EAGER = env.bool("CELERY_TASK_ALWAYS_EAGER", default=False)
CELERY_BROKER_URL = _env("CELERY_BROKER_URL", "redis://127.0.0.1:6379/1")
CELERY_RESULT_BACKEND = _env("CELERY_RESULT_BACKEND", "redis://127.0.0.1:6379/2")

# ----------------------------------------------------------------------------- object storage
AWS_ACCESS_KEY_ID = _env("AWS_ACCESS_KEY_ID", "minioadmin")
AWS_SECRET_ACCESS_KEY = _env("AWS_SECRET_ACCESS_KEY", "minioadmin")
AWS_S3_ENDPOINT_URL = _env("AWS_S3_ENDPOINT_URL", "http://127.0.0.1:9000")
AWS_S3_PUBLIC_ENDPOINT_URL = _env("AWS_S3_PUBLIC_ENDPOINT_URL", "http://localhost:9000")
_storage_options = cast(dict[str, dict[str, Any]], STORAGES)["default"]["OPTIONS"]
_storage_options["endpoint_url"] = AWS_S3_ENDPOINT_URL

# ----------------------------------------------------------------------------- media tools
FFMPEG_BIN = _tool("FFMPEG_BIN", "ffmpeg/bin/ffmpeg.exe")
FFPROBE_BIN = _tool("FFPROBE_BIN", "ffmpeg/bin/ffprobe.exe")
SHAKA_PACKAGER_BIN = _tool("SHAKA_PACKAGER_BIN", "shaka/packager.exe")
# One-pass CRF: about half the time of two-pass on a laptop.
TRANSCODE_MODE = _env("TRANSCODE_MODE", "crf")
MEDIA_WORK_DIR = _env("MEDIA_WORK_DIR", str(TOOLS_DIR / "data" / "work"))

# ----------------------------------------------------------------------------- live
MEDIAMTX_API_URL = _env("MEDIAMTX_API_URL", "http://127.0.0.1:9997")
LIVE_HOOK_SECRET = _env("LIVE_HOOK_SECRET", "native-dev-only-live-hook-secret")
# start.ps1 sets this (and the API, dashboard and player URLs) from the ports in common.ps1.
LIVE_HOOK_URL = _env("LIVE_HOOK_URL", "http://127.0.0.1:8010/internal/live")
LIVE_TRANSCODER_INPUT = _env("LIVE_TRANSCODER_INPUT", "rtsp://127.0.0.1:8554")
LIVE_RUNNER_ADDRESS = _env("LIVE_RUNNER_ADDRESS", "127.0.0.1:8095")
