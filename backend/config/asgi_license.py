"""ASGI entrypoint for the standalone license service (HTTP only)."""

import os

from django.core.asgi import get_asgi_application

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings.license")

application = get_asgi_application()
