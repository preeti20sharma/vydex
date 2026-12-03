from .base import *
from .base import CONTENT_SECURITY_POLICY, env

DEBUG = env.bool("DJANGO_DEBUG", default=True)
ALLOWED_HOSTS = env.list(
    "DJANGO_ALLOWED_HOSTS", default=["localhost", "127.0.0.1", "api.localhost", "web"]
)

# No manifest needed in development
STORAGES["staticfiles"] = {"BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage"}

# Report CSP violations instead of blocking while pages are being built
CONTENT_SECURITY_POLICY_REPORT_ONLY = CONTENT_SECURITY_POLICY
CONTENT_SECURITY_POLICY = None  # type: ignore[assignment]

LOG_JSON = env.bool("LOG_JSON", default=False)
LOGGING = build_logging_config(level=LOG_LEVEL, json=LOG_JSON)

CELERY_TASK_ALWAYS_EAGER = env.bool("CELERY_TASK_ALWAYS_EAGER", default=False)
