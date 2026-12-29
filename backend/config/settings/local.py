"""Run the API on one machine with nothing else installed: no Docker, Postgres or Redis.

SQLite in ``backend/db.sqlite3``, in-memory cache and websocket layer, Celery tasks run inline,
emails printed to the console. Good for clicking through the dashboard; uploads need object
storage (MinIO or S3) and the media tools, so use Docker for the full pipeline.

    DJANGO_SETTINGS_MODULE=config.settings.local
"""

from .dev import *
from .dev import API_URL, BASE_DIR, env

DATABASES = {"default": env.db("DATABASE_URL", default=f"sqlite:///{BASE_DIR / 'db.sqlite3'}")}
CACHES = {"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}}
SESSION_ENGINE = "django.contrib.sessions.backends.db"
CHANNEL_LAYERS = {"default": {"BACKEND": "channels.layers.InMemoryChannelLayer"}}

CELERY_TASK_ALWAYS_EAGER = True
CELERY_BROKER_URL = "memory://"
CELERY_RESULT_BACKEND = "cache+memory://"

# Playback sessions live in this process's memory, so the API also answers license requests.
LICENSE_URL = f"{API_URL.rstrip('/')}/license"

EMAIL_BACKEND = "django.core.mail.backends.console.EmailBackend"
