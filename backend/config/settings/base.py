"""Settings shared by every deployment (web, workers, license service).

Environment-specific modules (dev, prod, test, license) import * from here and override.
All secrets and endpoints come from environment variables; see the repo-root .env.example.
"""

from __future__ import annotations

import tempfile
from datetime import timedelta
from pathlib import Path

import environ
from csp.constants import NONE, SELF

from config.brand import BRAND, BRAND_NAME
from config.logging import build_logging_config

BASE_DIR = Path(__file__).resolve().parents[2]  # backend/
REPO_ROOT = BASE_DIR.parent

env = environ.Env()
for candidate in (REPO_ROOT / ".env", BASE_DIR / ".env"):
    if candidate.is_file():
        env.read_env(str(candidate))
        break

# ----------------------------------------------------------------------------- core
SECRET_KEY = env("DJANGO_SECRET_KEY", default="insecure-dev-key-change-me")
DEBUG = env.bool("DJANGO_DEBUG", default=False)
ALLOWED_HOSTS: list[str] = env.list("DJANGO_ALLOWED_HOSTS", default=["localhost", "127.0.0.1"])
CSRF_TRUSTED_ORIGINS: list[str] = env.list("CSRF_TRUSTED_ORIGINS", default=[])

BRAND_INFO = BRAND
BRAND_DISPLAY_NAME = BRAND_NAME

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "django.contrib.postgres",
    # third party
    "corsheaders",
    "rest_framework",
    "drf_spectacular",
    "drf_spectacular_sidecar",
    "channels",
    "django_celery_beat",
    "axes",
    "allauth",
    "allauth.account",
    "allauth.socialaccount",
    "allauth.socialaccount.providers.google",
    "allauth.socialaccount.providers.microsoft",
    "allauth.mfa",
    "allauth.headless",
    # local
    "apps.core",
    "apps.accounts",
    "apps.videos",
    "apps.playback",
    "apps.license",
    "apps.live",
    "apps.analytics",
    "apps.developers",
    "apps.billing",
    "apps.support",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",
    "apps.core.middleware.RequestContextMiddleware",
    "apps.core.middleware.PublicApiHostMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "allauth.account.middleware.AccountMiddleware",
    "apps.core.middleware.ActiveOrganizationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
    "csp.middleware.CSPMiddleware",
    # django-axes must be last
    "axes.middleware.AxesMiddleware",
]

ROOT_URLCONF = "config.urls"
PUBLIC_API_URLCONF = "config.urls_public"
WSGI_APPLICATION = "config.wsgi.application"
ASGI_APPLICATION = "config.asgi.application"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [BASE_DIR / "templates"],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

# ----------------------------------------------------------------------------- data
DATABASES = {
    "default": env.db("DATABASE_URL", default=f"sqlite:///{BASE_DIR / 'db.sqlite3'}"),
}
DATABASES["default"]["CONN_HEALTH_CHECKS"] = True
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

REDIS_URL = env("REDIS_URL", default="redis://localhost:6379/0")
CACHES = {
    "default": {
        "BACKEND": "django_redis.cache.RedisCache",
        "LOCATION": REDIS_URL,
        "OPTIONS": {"CLIENT_CLASS": "django_redis.client.DefaultClient"},
        "KEY_PREFIX": "vs",
    }
}
SESSION_ENGINE = "django.contrib.sessions.backends.cached_db"

CLICKHOUSE = {
    "host": env("CLICKHOUSE_HOST", default="localhost"),
    "port": env.int("CLICKHOUSE_PORT", default=8123),
    "username": env("CLICKHOUSE_USER", default="default"),
    "password": env("CLICKHOUSE_PASSWORD", default=""),
    "database": env("CLICKHOUSE_DATABASE", default="vaultstream"),
}

# ----------------------------------------------------------------------------- auth
AUTH_USER_MODEL = "accounts.User"
AUTHENTICATION_BACKENDS = [
    "axes.backends.AxesStandaloneBackend",
    # allauth's backend logs in by email; ModelBackend keeps the Django admin working.
    "allauth.account.auth_backends.AuthenticationBackend",
    "django.contrib.auth.backends.ModelBackend",
]
PASSWORD_HASHERS = [
    "django.contrib.auth.hashers.Argon2PasswordHasher",
    "django.contrib.auth.hashers.PBKDF2PasswordHasher",
    "django.contrib.auth.hashers.ScryptPasswordHasher",
]
AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {
        "NAME": "django.contrib.auth.password_validation.MinimumLengthValidator",
        "OPTIONS": {"min_length": 10},
    },
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

AXES_FAILURE_LIMIT = 5
AXES_COOLOFF_TIME = timedelta(minutes=30)
AXES_LOCKOUT_PARAMETERS = [["username", "ip_address"]]
AXES_USERNAME_FORM_FIELD = "email"
AXES_RESET_ON_SUCCESS = True
# The dashboard signs in through JSON, so a lockout answers in the API error shape.
AXES_LOCKOUT_CALLABLE = "apps.accounts.lockout.lockout_response"

# ----------------------------------------------------------------------------- allauth (headless)
# The dashboard SPA talks to allauth's headless API at /api/auth/browser/v1/... with the session
# cookie and CSRF, like the rest of the dashboard API. allauth renders no HTML pages; links in its
# emails point at the SPA routes below.
DASHBOARD_URL = env("DASHBOARD_URL", default="http://localhost:5173/app")
HEADLESS_ONLY = True
HEADLESS_CLIENTS = ("browser",)
HEADLESS_FRONTEND_URLS = {
    "account_confirm_email": f"{DASHBOARD_URL}/auth/verify-email/{{key}}",
    "account_reset_password": f"{DASHBOARD_URL}/auth/forgot-password",
    "account_reset_password_from_key": f"{DASHBOARD_URL}/auth/reset-password/{{key}}",
    "account_signup": f"{DASHBOARD_URL}/auth/signup",
    "socialaccount_login_error": f"{DASHBOARD_URL}/auth/login",
}
# Set SIGNUP_OPEN=false to stop new signups (invited users can still join).
SIGNUP_OPEN = env.bool("SIGNUP_OPEN", default=True)
ACCOUNT_EMAIL_NOTIFICATIONS = True  # password changed, 2FA on/off, and similar
ACCOUNT_ADAPTER = "apps.accounts.adapters.AccountAdapter"
SOCIALACCOUNT_ADAPTER = "apps.accounts.adapters.SocialAccountAdapter"
ACCOUNT_SIGNUP_FORM_CLASS = "apps.accounts.forms.SignupForm"
ACCOUNT_USER_MODEL_USERNAME_FIELD = None
ACCOUNT_LOGIN_METHODS = {"email"}
# Confirm password and the terms box are checked by the form; the API takes one password.
ACCOUNT_SIGNUP_FIELDS = ["email*", "password1*"]
ACCOUNT_UNIQUE_EMAIL = True
ACCOUNT_EMAIL_VERIFICATION = "mandatory"
# A 6-character code typed into the open dashboard tab: works with a resend button and keeps the
# signup in one browser session. Password reset still uses an emailed link.
ACCOUNT_EMAIL_VERIFICATION_BY_CODE_ENABLED = True
ACCOUNT_EMAIL_VERIFICATION_SUPPORTS_RESEND = True
ACCOUNT_LOGIN_ON_EMAIL_CONFIRMATION = True
ACCOUNT_EMAIL_CONFIRMATION_EXPIRE_DAYS = 3
ACCOUNT_CONFIRM_EMAIL_ON_GET = False
ACCOUNT_LOGOUT_ON_PASSWORD_CHANGE = False
ACCOUNT_LOGIN_ON_PASSWORD_RESET = False
ACCOUNT_PREVENT_ENUMERATION = True
ACCOUNT_EMAIL_SUBJECT_PREFIX = f"[{BRAND_NAME}] "
ACCOUNT_RATE_LIMITS = {
    "login_failed": "10/m/ip,5/5m/key",
    "signup": "20/m/ip",
    "confirm_email": "1/1m/key",
    "reset_password": "20/m/ip,5/m/key",
    "reset_password_from_key": "20/m/ip",
}
SOCIALACCOUNT_ONLY = False
SOCIALACCOUNT_AUTO_SIGNUP = True
SOCIALACCOUNT_EMAIL_AUTHENTICATION = False  # never sign in to an account just by a matching email
SOCIALACCOUNT_STORE_TOKENS = False
SOCIALACCOUNT_REQUESTS_TIMEOUT = 10
# A provider shows on the sign-in screen only when its client id is set.
GOOGLE_CLIENT_ID = env("GOOGLE_CLIENT_ID", default="")
MICROSOFT_CLIENT_ID = env("MICROSOFT_CLIENT_ID", default="")
SOCIALACCOUNT_PROVIDERS: dict[str, dict[str, object]] = {}
if GOOGLE_CLIENT_ID:
    SOCIALACCOUNT_PROVIDERS["google"] = {
        "APPS": [
            {"client_id": GOOGLE_CLIENT_ID, "secret": env("GOOGLE_CLIENT_SECRET", default="")}
        ],
        "SCOPE": ["profile", "email"],
        "AUTH_PARAMS": {"prompt": "select_account"},
        "EMAIL_AUTHENTICATION": True,  # Google only returns verified addresses
    }
if MICROSOFT_CLIENT_ID:
    SOCIALACCOUNT_PROVIDERS["microsoft"] = {
        "APPS": [
            {
                "client_id": MICROSOFT_CLIENT_ID,
                "secret": env("MICROSOFT_CLIENT_SECRET", default=""),
                "settings": {"tenant": env("MICROSOFT_TENANT_ID", default="common")},
            }
        ],
        "SCOPE": ["User.Read"],
    }
MFA_SUPPORTED_TYPES = ["totp", "recovery_codes"]
MFA_TOTP_ISSUER = BRAND_NAME
MFA_RECOVERY_CODE_COUNT = 10

# ----------------------------------------------------------------------------- security
SESSION_COOKIE_HTTPONLY = True
SESSION_COOKIE_SAMESITE = "Lax"
SESSION_COOKIE_NAME = "vs_session"
CSRF_COOKIE_NAME = "vs_csrftoken"
CSRF_COOKIE_HTTPONLY = False  # the SPA reads it and echoes it in X-CSRFToken
CSRF_COOKIE_SAMESITE = "Lax"
SECURE_CONTENT_TYPE_NOSNIFF = True
SECURE_REFERRER_POLICY = "strict-origin-when-cross-origin"
SECURE_CROSS_ORIGIN_OPENER_POLICY = "same-origin"
X_FRAME_OPTIONS = "DENY"

CORS_ALLOWED_ORIGINS: list[str] = env.list("CORS_ALLOWED_ORIGINS", default=[])
CORS_ALLOW_CREDENTIALS = True
CORS_ALLOW_HEADERS = (
    "accept",
    "authorization",
    "content-type",
    "idempotency-key",
    "x-csrftoken",
    "x-organization",
    "x-requested-with",
)

CONTENT_SECURITY_POLICY = {
    "DIRECTIVES": {
        "default-src": [SELF],
        "script-src": [SELF],
        # Swagger UI and Redoc inject inline styles
        "style-src": [SELF, "'unsafe-inline'"],
        "img-src": [SELF, "data:", "blob:"],
        "font-src": [SELF, "data:"],
        "connect-src": [SELF],
        "worker-src": [SELF, "blob:"],
        "frame-ancestors": [NONE],
        "object-src": [NONE],
        "base-uri": [SELF],
        "form-action": [SELF],
    }
}

# ----------------------------------------------------------------------------- i18n
LANGUAGE_CODE = "en-us"
TIME_ZONE = "UTC"
USE_I18N = True
USE_TZ = True

# ----------------------------------------------------------------------------- static and media
STATIC_URL = "/static/"
STATIC_ROOT = BASE_DIR / "staticfiles"

AWS_ACCESS_KEY_ID = env("AWS_ACCESS_KEY_ID", default=None)
AWS_SECRET_ACCESS_KEY = env("AWS_SECRET_ACCESS_KEY", default=None)
AWS_S3_REGION_NAME = env("AWS_S3_REGION_NAME", default="us-east-1")
AWS_S3_ENDPOINT_URL = env("AWS_S3_ENDPOINT_URL", default=None)
# Endpoint browsers use for presigned URLs when it differs from the one the servers use (Docker).
AWS_S3_PUBLIC_ENDPOINT_URL = env("AWS_S3_PUBLIC_ENDPOINT_URL", default=None)
S3_BUCKET_SOURCE = env("S3_BUCKET_SOURCE", default="vs-source")
S3_BUCKET_MEDIA = env("S3_BUCKET_MEDIA", default="vs-media")
CDN_BASE_URL = env("CDN_BASE_URL", default="")
CLOUDFRONT_KEY_PAIR_ID = env("CLOUDFRONT_KEY_PAIR_ID", default="")
CLOUDFRONT_PRIVATE_KEY = env("CLOUDFRONT_PRIVATE_KEY", default="")

STORAGES = {
    "default": {
        "BACKEND": "storages.backends.s3.S3Storage",
        "OPTIONS": {
            "bucket_name": S3_BUCKET_MEDIA,
            "endpoint_url": AWS_S3_ENDPOINT_URL,
            "region_name": AWS_S3_REGION_NAME,
            "default_acl": None,
            "querystring_auth": True,
            "file_overwrite": False,
        },
    },
    "staticfiles": {"BACKEND": "whitenoise.storage.CompressedManifestStaticFilesStorage"},
}

# ----------------------------------------------------------------------------- email
EMAIL_CONFIG = env.email_url("EMAIL_URL", default="smtp://localhost:1025")
EMAIL_BACKEND = EMAIL_CONFIG["EMAIL_BACKEND"]
EMAIL_HOST = EMAIL_CONFIG.get("EMAIL_HOST", "localhost")
EMAIL_PORT = EMAIL_CONFIG.get("EMAIL_PORT", 25)
EMAIL_HOST_USER = EMAIL_CONFIG.get("EMAIL_HOST_USER", "")
EMAIL_HOST_PASSWORD = EMAIL_CONFIG.get("EMAIL_HOST_PASSWORD", "")
EMAIL_USE_TLS = EMAIL_CONFIG.get("EMAIL_USE_TLS", False)
EMAIL_USE_SSL = EMAIL_CONFIG.get("EMAIL_USE_SSL", False)
DEFAULT_FROM_EMAIL = env("DEFAULT_FROM_EMAIL", default=f"{BRAND_NAME} <no-reply@{BRAND['domain']}>")
ANYMAIL_PROVIDER = env("ANYMAIL_PROVIDER", default="")
ANYMAIL_API_KEY = env("ANYMAIL_API_KEY", default="")

# ----------------------------------------------------------------------------- DRF and OpenAPI
REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": [
        "rest_framework.authentication.SessionAuthentication",
    ],
    "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.IsAuthenticated"],
    "DEFAULT_SCHEMA_CLASS": "drf_spectacular.openapi.AutoSchema",
    "DEFAULT_PAGINATION_CLASS": "apps.core.pagination.DefaultPagination",
    "PAGE_SIZE": 25,
    "DEFAULT_THROTTLE_CLASSES": [
        "rest_framework.throttling.AnonRateThrottle",
        "rest_framework.throttling.UserRateThrottle",
    ],
    "DEFAULT_THROTTLE_RATES": {
        "anon": "60/min",
        "user": "600/min",
        # Players starting a session, per viewer IP. A page with several players makes one each.
        "playback": env("PLAYBACK_THROTTLE", default="120/min"),
        # Public site forms (contact, affiliate): per IP, on top of the anon rate.
        "site_form": env("SITE_FORM_THROTTLE", default="5/hour"),
    },
    "EXCEPTION_HANDLER": "apps.core.exceptions.api_exception_handler",
    "TEST_REQUEST_DEFAULT_FORMAT": "json",
}

SPECTACULAR_SETTINGS = {
    "TITLE": f"{BRAND_NAME} API",
    "DESCRIPTION": (
        f"{BRAND_NAME} REST API. The public API at /v1 authenticates with "
        "`Authorization: Apisecret <key>`; the dashboard API at /api/app uses the session cookie."
    ),
    "VERSION": "1.0.0",
    "SERVE_INCLUDE_SCHEMA": False,
    "SWAGGER_UI_DIST": "SIDECAR",
    "SWAGGER_UI_FAVICON_HREF": "SIDECAR",
    "REDOC_DIST": "SIDECAR",
    "COMPONENT_SPLIT_REQUEST": True,
    "SCHEMA_PATH_PREFIX": r"/(api/app|v1)",
    "ENUM_NAME_OVERRIDES": {
        "VideoStatusEnum": "apps.videos.models.VideoStatus",
        "SubscriptionStatusEnum": "apps.billing.models.Subscription.Status",
        "SubtitleStatusEnum": "apps.videos.models.Subtitle.Status",
        "SubtitleSourceEnum": "apps.videos.models.Subtitle.Source",
        "WebhookDeliveryStatusEnum": "apps.developers.models.DeliveryStatus",
        "WebhookEventEnum": "apps.developers.serializers.EVENT_CHOICES",
        "ApiFileKindEnum": "apps.videos.public_serializers.FILE_KINDS",
        "ListModeEnum": "apps.analytics.models.ListMode",
        "BlockedEntityTypeEnum": "apps.analytics.models.BlockedEntity.Type",
        "LiveStatusEnum": "apps.live.models.LiveStatus",
        "ChatModeEnum": "apps.live.models.ChatMode",
        "LatencyModeEnum": "apps.live.models.LatencyMode",
        "LiveSessionStatusEnum": "apps.live.models.LiveSession.Status",
        "RecordingStatusEnum": "apps.live.models.LiveSession.Recording",
        "ChatRoleEnum": "apps.live.models.ChatMessage.Role",
        "RoleEnum": "apps.core.roles.Role",
        "PollKindEnum": "apps.live.models.Poll.Kind",
        "PollStatusEnum": "apps.live.models.Poll.Status",
        "InvoiceStatusEnum": "apps.billing.models.Invoice.Status",
        "OrderStatusEnum": "apps.billing.models.Order.Status",
        "OrderKindEnum": "apps.billing.models.Order.Kind",
        "OrderActionEnum": "apps.billing.models.Order.Action",
        "PaymentKindEnum": "apps.billing.models.Payment.Kind",
        "PaymentStatusEnum": "apps.billing.models.Payment.Status",
        "UsageLevelEnum": "apps.billing.serializers.USAGE_LEVELS",
        "BillingPeriodEnum": "apps.billing.serializers.PERIODS",
        "MeterUnitEnum": "apps.billing.serializers.METER_UNITS",
        "ActionEnum": "apps.videos.serializers.BulkActionSerializer.ACTIONS",
        "UsageWarningLevelEnum": "apps.billing.serializers.WARNING_LEVELS",
        "PriorityEnum": "apps.analytics.models.Priority",
        "LevelEnum": "apps.developers.models.ApiKeyLevel",
        "TopUpKindEnum": "apps.billing.models.TopUp.Kind",
        "SubscriptionKindEnum": "apps.billing.models.Subscription.Kind",
        "TicketStatusEnum": "apps.support.models.Ticket.Status",
        "TicketCategoryEnum": "apps.support.models.Ticket.Category",
        "TicketPriorityEnum": "apps.support.models.Ticket.Priority",
    },
}

# ----------------------------------------------------------------------------- Channels
CHANNELS_REDIS_URL = env("CHANNELS_REDIS_URL", default="redis://localhost:6379/3")
CHANNEL_LAYERS = {
    "default": {
        "BACKEND": "channels_redis.core.RedisChannelLayer",
        "CONFIG": {"hosts": [CHANNELS_REDIS_URL], "capacity": 1500, "expiry": 30},
    }
}

# ----------------------------------------------------------------------------- Celery
CELERY_BROKER_URL = env("CELERY_BROKER_URL", default="redis://localhost:6379/1")
CELERY_RESULT_BACKEND = env("CELERY_RESULT_BACKEND", default="redis://localhost:6379/2")
CELERY_TASK_ACKS_LATE = True
CELERY_TASK_REJECT_ON_WORKER_LOST = True
CELERY_WORKER_PREFETCH_MULTIPLIER = 1
CELERY_TASK_TIME_LIMIT = 6 * 60 * 60
CELERY_TASK_SOFT_TIME_LIMIT = 5 * 60 * 60
CELERY_TASK_DEFAULT_QUEUE = "default"
CELERY_TASK_SERIALIZER = "json"
CELERY_RESULT_SERIALIZER = "json"
CELERY_ACCEPT_CONTENT = ["json"]
CELERY_RESULT_EXPIRES = timedelta(days=1)
CELERY_BEAT_SCHEDULER = "django_celery_beat.schedulers:DatabaseScheduler"
CELERY_TIMEZONE = "UTC"

# ----------------------------------------------------------------------------- product URLs
SITE_URL = env("SITE_URL", default="http://localhost:3000")
API_URL = env("API_URL", default="http://localhost:8000")
PUBLIC_API_HOST = env("PUBLIC_API_HOST", default="api.localhost")
PLAYER_URL = env("PLAYER_URL", default="http://localhost:5174")
LICENSE_URL = env("LICENSE_URL", default="http://localhost:8001")
# Serve the license endpoints from this API process too, under /license/ (one-process local runs).
LICENSE_IN_API = env.bool("LICENSE_IN_API", default=False)

# The player iframe calls the playback endpoints from its own origin, without cookies.
_player_origin = "/".join(PLAYER_URL.split("/")[:3])
if _player_origin not in CORS_ALLOWED_ORIGINS:
    CORS_ALLOWED_ORIGINS.append(_player_origin)

# ----------------------------------------------------------------------------- client addresses
# Reverse proxies in front of Django that append to X-Forwarded-For (1 behind an AWS ALB, 2 with
# CloudFront in front of it). 0 = use the socket address. Set it right: IP rules depend on it.
TRUSTED_PROXY_COUNT = env.int("TRUSTED_PROXY_COUNT", default=0)
REST_FRAMEWORK["NUM_PROXIES"] = TRUSTED_PROXY_COUNT  # throttles count the same client IP
# Request header holding the viewer's ISO country code, set by the CDN or load balancer
# (CloudFront-Viewer-Country, CF-IPCountry). Empty = unknown, and country rules then fail closed.
GEOIP_COUNTRY_HEADER = env("GEOIP_COUNTRY_HEADER", default="")

# ----------------------------------------------------------------------------- playback security
PLAYBACK_INFO_SIGNING_KEY = env("PLAYBACK_INFO_SIGNING_KEY", default=SECRET_KEY)
FIELD_ENCRYPTION_KEY = env("FIELD_ENCRYPTION_KEY", default="")
KMS_KEY_ID = env("KMS_KEY_ID", default="")
OTP_DEFAULT_TTL = env.int("OTP_DEFAULT_TTL", default=300)
OTP_MAX_TTL = 365 * 24 * 60 * 60  # static (Quick embed) OTPs: one year at most
# How long a started playback session can fetch keys and segments (seconds).
PLAYBACK_SESSION_TTL = env.int("PLAYBACK_SESSION_TTL", default=6 * 60 * 60)
# Multi-DRM provider (apps.license.providers): none (the "Encrypted" AES-128/ClearKey tier),
# mock (tests and local runs only; check --deploy refuses it), or a vendor stub: pallycon, ezdrm,
# axinom, buydrm. The vendor classes are documented stubs in this build and keep playback on the
# Encrypted tier; their settings are listed here so an implementation has a place to read them.
DRM_PROVIDER = env("DRM_PROVIDER", default="none")
# MockDrmProvider derives its keys from this (default: SECRET_KEY).
DRM_MOCK_SECRET = env("DRM_MOCK_SECRET", default="")
DRM_PALLYCON_SITE_ID = env("DRM_PALLYCON_SITE_ID", default="")
DRM_PALLYCON_SITE_KEY = env("DRM_PALLYCON_SITE_KEY", default="")
DRM_PALLYCON_ACCESS_KEY = env("DRM_PALLYCON_ACCESS_KEY", default="")
DRM_PALLYCON_KMS_URL = env("DRM_PALLYCON_KMS_URL", default="")
DRM_PALLYCON_LICENSE_URL = env("DRM_PALLYCON_LICENSE_URL", default="")
DRM_EZDRM_USERNAME = env("DRM_EZDRM_USERNAME", default="")
DRM_EZDRM_PASSWORD = env("DRM_EZDRM_PASSWORD", default="")
DRM_EZDRM_KEY_URL = env("DRM_EZDRM_KEY_URL", default="")
DRM_EZDRM_LICENSE_URL = env("DRM_EZDRM_LICENSE_URL", default="")
DRM_EZDRM_AUTH_SECRET = env("DRM_EZDRM_AUTH_SECRET", default="")
DRM_AXINOM_TENANT_ID = env("DRM_AXINOM_TENANT_ID", default="")
DRM_AXINOM_MANAGEMENT_KEY_ID = env("DRM_AXINOM_MANAGEMENT_KEY_ID", default="")
DRM_AXINOM_MANAGEMENT_KEY = env("DRM_AXINOM_MANAGEMENT_KEY", default="")
DRM_AXINOM_COMMUNICATION_KEY_ID = env("DRM_AXINOM_COMMUNICATION_KEY_ID", default="")
DRM_AXINOM_COMMUNICATION_KEY = env("DRM_AXINOM_COMMUNICATION_KEY", default="")
DRM_AXINOM_LICENSE_URL = env("DRM_AXINOM_LICENSE_URL", default="")
DRM_BUYDRM_USER_KEY = env("DRM_BUYDRM_USER_KEY", default="")
DRM_BUYDRM_SIGNING_KEY = env("DRM_BUYDRM_SIGNING_KEY", default="")
DRM_BUYDRM_KEY_URL = env("DRM_BUYDRM_KEY_URL", default="")
DRM_BUYDRM_LICENSE_URL = env("DRM_BUYDRM_LICENSE_URL", default="")
# App integrity verdicts (POST /v1/playback/integrity). "stub" records every verdict as
# "unverified": verifying Play Integrity or App Attest needs your Google Cloud project and Apple
# team credentials (free platform services, but they need your own accounts).
APP_INTEGRITY_MODE = env("APP_INTEGRITY_MODE", default="stub")
TRASH_RETENTION_DAYS = 7

# ----------------------------------------------------------------------------- public API
# Token bucket per API key and scope: ``rate`` tokens a minute refill a bucket of ``burst``.
API_RATE_LIMITS = {
    "default": {
        "rate": env.int("API_RATE_PER_MINUTE", default=600),
        "burst": env.int("API_RATE_BURST", default=120),
    },
    # Minting OTPs happens once per page view, so it has its own, larger bucket.
    "otp": {
        "rate": env.int("API_OTP_RATE_PER_MINUTE", default=6000),
        "burst": env.int("API_OTP_RATE_BURST", default=1000),
    },
    # Player heartbeats, per playback session (not per key): one every 10 s plus pause and seek.
    "heartbeat": {
        "rate": env.int("HEARTBEAT_RATE_PER_MINUTE", default=30),
        "burst": env.int("HEARTBEAT_RATE_BURST", default=20),
    },
    # Live chat messages and votes, per WebSocket connection.
    "chat": {
        "rate": env.int("CHAT_RATE_PER_MINUTE", default=20),
        "burst": env.int("CHAT_RATE_BURST", default=5),
    },
}
IDEMPOTENCY_TTL = 24 * 60 * 60  # stored responses to Idempotency-Key requests, seconds
WEBHOOK_TIMEOUT = env.int("WEBHOOK_TIMEOUT", default=10)
# An endpoint whose every attempt failed for this many days (and at least this many times) is
# switched off and the change audit-logged.
WEBHOOK_AUTO_DISABLE_DAYS = env.int("WEBHOOK_AUTO_DISABLE_DAYS", default=5)
WEBHOOK_AUTO_DISABLE_MIN_FAILURES = env.int("WEBHOOK_AUTO_DISABLE_MIN_FAILURES", default=15)
# Public API usage counters (Developers > Usage). On: each request is one Redis HINCRBY and
# workers.maintenance.flush_api_usage writes the totals every API_USAGE_FLUSH_SECONDS (read by
# config/celery.py). Off: each request updates its ApiUsageDaily row at once.
API_USAGE_BUFFER = env.bool("API_USAGE_BUFFER", default=True)

# ----------------------------------------------------------------------------- analytics
# Event store: clickhouse (Docker, production) or sql (Django models; local runs and tests).
ANALYTICS_STORE = env("ANALYTICS_STORE", default="clickhouse")
# Buffer events in Redis and write them in batches (workers.analytics.flush_events, every
# ANALYTICS_FLUSH_SECONDS, read by config/celery.py). Off = write each event at once (fine for the
# sql store, slow for ClickHouse). Piracy rules run every PIRACY_RULES_MINUTES (default 5).
ANALYTICS_BUFFER = env.bool("ANALYTICS_BUFFER", default=True)
# Flush early when this many rows wait; rows per insert.
ANALYTICS_FLUSH_SIZE = env.int("ANALYTICS_FLUSH_SIZE", default=2000)
ANALYTICS_FLUSH_BATCH = env.int("ANALYTICS_FLUSH_BATCH", default=5000)
# Seconds between player heartbeats (sent to the player in each heartbeat response).
ANALYTICS_HEARTBEAT_INTERVAL = env.int("ANALYTICS_HEARTBEAT_INTERVAL", default=10)

# ----------------------------------------------------------------------------- media and live
FFMPEG_BIN = env("FFMPEG_BIN", default="ffmpeg")
FFPROBE_BIN = env("FFPROBE_BIN", default="ffprobe")
SHAKA_PACKAGER_BIN = env("SHAKA_PACKAGER_BIN", default="packager")
# two_pass (default, best quality per bit for VOD) or crf (faster, constant quality).
TRANSCODE_MODE = env("TRANSCODE_MODE", default="two_pass")
TRANSCODE_TIMEOUT = env.int("TRANSCODE_TIMEOUT", default=4 * 60 * 60)
MEDIA_WORK_DIR = env(
    "MEDIA_WORK_DIR", default=str(Path(tempfile.gettempdir()) / "vaultstream-work")
)
MAX_UPLOAD_BYTES = env.int("MAX_UPLOAD_BYTES", default=100 * 10**9)  # decimal, as displayed
# URL imports refuse private and loopback addresses. Turn this on only for local development.
IMPORT_ALLOW_PRIVATE_NETWORKS = env.bool("IMPORT_ALLOW_PRIVATE_NETWORKS", default=False)
# Automatic captions with faster-whisper on our own workers (pip install ".[captions]").
CAPTIONS_ENABLED = env.bool("CAPTIONS_ENABLED", default=False)
WHISPER_MODEL = env("WHISPER_MODEL", default="small")
WHISPER_DEVICE = env("WHISPER_DEVICE", default="cpu")
MEDIAMTX_API_URL = env("MEDIAMTX_API_URL", default="http://localhost:9997")
LIVE_RTMP_INGEST_URL = env("LIVE_RTMP_INGEST_URL", default="rtmp://localhost:1935/live")
LIVE_SRT_INGEST_URL = env("LIVE_SRT_INGEST_URL", default="srt://localhost:8890")
# Shared secret for /internal/live/* (MediaMTX auth hook, transcoder ready/not-ready/stats).
# Empty refuses every hook call, so live ingest is off until it is set.
LIVE_HOOK_SECRET = env("LIVE_HOOK_SECRET", default="")
# Where the transcoder (in the MediaMTX container) reaches this API's /internal/live/ hooks.
LIVE_HOOK_URL = env("LIVE_HOOK_URL", default="http://localhost:8000/internal/live")
# What the transcoder reads from: MediaMTX's own RTSP output of the path.
LIVE_TRANSCODER_INPUT = env("LIVE_TRANSCODER_INPUT", default="rtsp://localhost:8554")
# host:port of ``python -m workers.live runner``, which runs transcoders outside MediaMTX's job
# object so they can stop cleanly on Windows (config.settings.native). Empty = run in place.
LIVE_RUNNER_ADDRESS = env("LIVE_RUNNER_ADDRESS", default="")
# Viewer chat WebSocket base (wss://api.example.com); empty = API_URL with ws(s)://.
LIVE_CHAT_WS_URL = env("LIVE_CHAT_WS_URL", default="")
# Extra page origins allowed to open the viewer chat socket (the player origin always is).
LIVE_CHAT_ALLOWED_ORIGINS: list[str] = env.list("LIVE_CHAT_ALLOWED_ORIGINS", default=[])
# Readers MediaMTX may serve: the transcoder reads RTSP from inside the container. Reads from
# other addresses are refused; viewers only ever get the encrypted HLS from our storage.
LIVE_INTERNAL_READS = env.bool("LIVE_INTERNAL_READS", default=True)
LIVE_READ_NETWORKS: list[str] = env.list(
    "LIVE_READ_NETWORKS",
    default=["127.0.0.0/8", "::1/128", "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "fc00::/7"],
)
# An encoder that drops may reconnect to an ended stream within this many seconds.
LIVE_RECONNECT_GRACE = env.int("LIVE_RECONNECT_GRACE", default=120)
# The recording task waits this long for the transcoder's final upload before going ahead.
LIVE_RECORDING_WAIT = env.int("LIVE_RECORDING_WAIT", default=300)
# Live segments (the DVR window and the recording's source) are deleted after this many hours.
LIVE_SEGMENT_RETENTION_HOURS = env.int("LIVE_SEGMENT_RETENTION_HOURS", default=24)
# How often Celery Beat polls MediaMTX for ingest health (seconds).
LIVE_HEALTH_SECONDS = env.int("LIVE_HEALTH_SECONDS", default=10)

# ----------------------------------------------------------------------------- third-party keys
TURNSTILE_SECRET_KEY = env("TURNSTILE_SECRET_KEY", default="")
# Staff addresses notified of contact requests and affiliate applications (comma-separated).
SITE_FORM_NOTIFY_EMAILS: list[str] = env.list("SITE_FORM_NOTIFY_EMAILS", default=[])

# ----------------------------------------------------------------------------- billing and support
# Who takes payment (apps/billing/providers): manual = invoices paid by bank transfer and marked
# paid by staff; fake = every checkout completes at once (tests and demos; refused by
# check --deploy). A real processor is a new provider module with its own keys (see the README).
PAYMENT_PROVIDER = env("PAYMENT_PROVIDER", default="manual")
# Shown on manual invoices, ";"-separated "Label: value" lines, e.g. "Bank: ...;IBAN: ...".
BILLING_BANK_DETAILS: list[str] = [
    line.strip() for line in env("BILLING_BANK_DETAILS", default="").split(";") if line.strip()
]
# The seller block printed on invoices, ";"-separated lines.
BILLING_SELLER_ADDRESS: list[str] = [
    line.strip()
    for line in (env("BILLING_SELLER_ADDRESS", default="") or BRAND["legalName"]).split(";")
    if line.strip()
]
BILLING_INVOICE_PREFIX = env("BILLING_INVOICE_PREFIX", default="INV")
BILLING_INVOICE_DUE_DAYS = env.int("BILLING_INVOICE_DUE_DAYS", default=14)
# Tax: a flat percentage (0 until tax registration), or BILLING_TAX_HOOK, a dotted path to a
# callable (org, subtotal) -> (label, rate_percent, amount) for real rules.
BILLING_TAX_RATE = env("BILLING_TAX_RATE", default="0")
BILLING_TAX_LABEL = env("BILLING_TAX_LABEL", default="Tax")
BILLING_TAX_HOOK = env("BILLING_TAX_HOOK", default="")
# Staff told about every new invoice that waits for a manual payment (comma-separated).
BILLING_NOTIFY_EMAILS: list[str] = env.list("BILLING_NOTIFY_EMAILS", default=[])
# Support tickets from the dashboard are emailed here (comma-separated).
# An empty value (as in .env.example) means the default, like an unset one.
SUPPORT_NOTIFY_EMAILS: list[str] = env.list("SUPPORT_NOTIFY_EMAILS", default=[]) or [
    BRAND["supportEmail"]
]
# "Book a demo" in the dashboard's Support page: the same scheduling page as the marketing site.
DEMO_CALENDAR_URL = env("DEMO_CALENDAR_URL", default="") or env(
    "NEXT_PUBLIC_DEMO_CALENDAR_URL", default=""
)

# ----------------------------------------------------------------------------- observability
LOG_LEVEL = env("LOG_LEVEL", default="INFO")
LOG_JSON = env.bool("LOG_JSON", default=True)
LOGGING = build_logging_config(level=LOG_LEVEL, json=LOG_JSON)
SENTRY_DSN = env("SENTRY_DSN", default="")
SENTRY_ENVIRONMENT = env("SENTRY_ENVIRONMENT", default="development")
OTEL_EXPORTER_OTLP_ENDPOINT = env("OTEL_EXPORTER_OTLP_ENDPOINT", default="")
