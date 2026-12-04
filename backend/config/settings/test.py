"""Test settings: no external services. SQLite by default; CI sets DATABASE_URL to Postgres."""

from .base import *
from .base import env

DEBUG = False
SECRET_KEY = "test-secret-key-not-for-production-use-0123456789abcdef"
PLAYBACK_INFO_SIGNING_KEY = "test-playback-info-signing-key"
ALLOWED_HOSTS = ["testserver", "localhost", "api.testserver"]
PUBLIC_API_HOST = "api.testserver"
API_URL = "http://testserver"
LICENSE_IN_API = True
LICENSE_URL = "http://testserver/license"
PLAYER_URL = "http://player.testserver"

DATABASES = {"default": env.db("DATABASE_URL", default="sqlite:///:memory:")}

CACHES = {"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}}
SESSION_ENGINE = "django.contrib.sessions.backends.db"
CHANNEL_LAYERS = {"default": {"BACKEND": "channels.layers.InMemoryChannelLayer"}}

CELERY_TASK_ALWAYS_EAGER = True
CELERY_TASK_EAGER_PROPAGATES = True
CELERY_BROKER_URL = "memory://"
CELERY_RESULT_BACKEND = "cache+memory://"

STORAGES = {
    "default": {"BACKEND": "django.core.files.storage.InMemoryStorage"},
    "staticfiles": {"BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage"},
}
STATIC_ROOT = None  # type: ignore[assignment]  # WhiteNoise skips the root in tests

EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"

ANALYTICS_STORE = "sql"
ANALYTICS_BUFFER = False  # events are written at once; buffer tests turn it on
API_USAGE_BUFFER = False  # same for public API usage counters
PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]  # fast tests only
AXES_ENABLED = False

LOGGING = build_logging_config(level="WARNING", json=False)

PAYMENT_PROVIDER = "manual"
BILLING_NOTIFY_EMAILS = []
BILLING_BANK_DETAILS = ["Bank: Test Bank", "IBAN: GB00 TEST 0000 0000 0000 00"]
SUPPORT_NOTIFY_EMAILS = ["support@example.com"]
DEMO_CALENDAR_URL = ""
