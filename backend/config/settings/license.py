"""License service settings.

Same codebase as the API, deployed on its own (``config.asgi_license``) so it can be scaled and
audited independently. It exposes only health checks and the license endpoint: no admin, no
dashboard, no public API.
"""

import os

_env_module = os.environ.get("LICENSE_BASE_SETTINGS", "prod")
if _env_module == "dev":
    from .dev import *
else:
    from .prod import *

ROOT_URLCONF = "config.urls_license"
PUBLIC_API_URLCONF = "config.urls_license"
ASGI_APPLICATION = "config.asgi_license.application"

# The license endpoint is called cross-origin by the player iframe with a session token, never
# with cookies, so sessions, CSRF, messages and admin are not needed here.
MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "apps.core.middleware.RequestContextMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.middleware.common.CommonMiddleware",
]
CORS_ALLOW_ALL_ORIGINS = True  # the session token, not the origin, authorizes a license request
CORS_ALLOW_CREDENTIALS = False

# No admin, login or browser sessions on this service.
_EXCLUDED_APPS = {"django.contrib.admin", "django.contrib.messages", "axes", "django_celery_beat"}
INSTALLED_APPS = [
    a for a in INSTALLED_APPS if a not in _EXCLUDED_APPS and a.split(".")[0] != "allauth"
]
AUTHENTICATION_BACKENDS = ["django.contrib.auth.backends.ModelBackend"]
