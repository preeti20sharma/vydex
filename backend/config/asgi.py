"""ASGI entrypoint for the web tier: HTTP through Django, WebSockets through Channels.

Run with: gunicorn config.asgi:application -k uvicorn.workers.UvicornWorker
"""

import os

from django.core.asgi import get_asgi_application

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings.dev")

# Initialise Django before importing anything that touches models.
django_asgi_app = get_asgi_application()

from channels.auth import AuthMiddlewareStack  # noqa: E402
from channels.routing import ProtocolTypeRouter, URLRouter  # noqa: E402

from config.routing import websocket_urlpatterns  # noqa: E402

application = ProtocolTypeRouter(
    {
        "http": django_asgi_app,
        # Each route checks the Origin itself (config.routing): the viewer chat also accepts
        # the player's origin.
        "websocket": AuthMiddlewareStack(URLRouter(websocket_urlpatterns)),
    }
)
