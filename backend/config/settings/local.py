"""Run the API on one machine with nothing else installed: no Docker, Postgres or Redis.

SQLite in ``backend/db.sqlite3``, in-memory cache and websocket layer, Celery tasks run inline,
emails printed to the console. Good for clicking through the dashboard; uploads need object
storage (MinIO or S3) and the media tools, so use Docker for the full pipeline.

    DJANGO_SETTINGS_MODULE=config.settings.local
"""

from .dev import *
from .dev import API_URL, BASE_DIR, env

DATABASES = {"default": env.db("DATABASE_URL", default=f"sqlite:///{BASE_DIR / 'db.sqlite3'}")}
if DATABASES["default"]["ENGINE"] == "django.db.backends.sqlite3":
    # Concurrent writers (the dev server plus e2e tests or a load test) wait for the lock instead
    # of failing with "database is locked": WAL, immediate write transactions and a busy timeout.
    DATABASES["default"].setdefault("OPTIONS", {}).update(
        {
            "timeout": 20,
            "transaction_mode": "IMMEDIATE",
            "init_command": "PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;",
        }
    )
CACHES = {"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}}
SESSION_ENGINE = "django.contrib.sessions.backends.db"
CHANNEL_LAYERS = {"default": {"BACKEND": "channels.layers.InMemoryChannelLayer"}}

CELERY_TASK_ALWAYS_EAGER = True
CELERY_BROKER_URL = "memory://"
CELERY_RESULT_BACKEND = "cache+memory://"

EMAIL_BACKEND = "django.core.mail.backends.console.EmailBackend"

# Analytics events in SQLite, written as they arrive (no ClickHouse, no Beat to flush a buffer).
ANALYTICS_STORE = env("ANALYTICS_STORE", default="sql")
ANALYTICS_BUFFER = env.bool("ANALYTICS_BUFFER", default=False)
API_USAGE_BUFFER = env.bool("API_USAGE_BUFFER", default=False)

# No separate license service: the API answers key requests under /license/.
LICENSE_IN_API = env.bool("LICENSE_IN_API", default=True)
LICENSE_URL = env("LICENSE_URL", default=f"{API_URL}/license")
