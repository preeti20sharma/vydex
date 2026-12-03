"""Public API host routing, WebSockets, Celery routing, brand config, error shape."""

import pytest
from channels.db import database_sync_to_async
from channels.testing import WebsocketCommunicator
from django.contrib.auth.models import AnonymousUser
from django.test import Client

from apps.accounts.models import Organization, User
from apps.core.consumers import CLOSE_UNAUTHENTICATED, NotificationsConsumer
from apps.core.realtime import notify_org
from config.brand import BRAND_NAME, get_brand
from config.celery import app as celery_app

pytestmark = pytest.mark.django_db


def test_brand_comes_from_brand_json() -> None:
    assert BRAND_NAME == "Vaultstream"
    assert get_brand()["playerGlobal"] == "Vaultstream"


def test_public_api_on_main_host(client: Client) -> None:
    response = client.get("/v1/")
    assert response.status_code == 200
    assert response.json()["version"] == "v1"


def test_public_api_host_serves_only_public_routes(client: Client) -> None:
    assert client.get("/v1/", HTTP_HOST="api.testserver").status_code == 200
    # Dashboard API and admin do not exist on the API host.
    assert client.get("/api/app/me/", HTTP_HOST="api.testserver").status_code == 404
    assert client.get("/admin/", HTTP_HOST="api.testserver").status_code == 404


def test_unknown_host_is_rejected(client: Client) -> None:
    assert client.get("/healthz", HTTP_HOST="evil.example").status_code == 400


def test_error_shape(client: Client) -> None:
    body = client.get("/api/app/me/").json()
    assert body["code"] == "not_authenticated"
    assert body["message"]


@pytest.mark.parametrize(
    ("task", "queue"),
    [
        ("workers.media.transcode", "media"),
        ("workers.packaging.package", "packaging"),
        ("workers.captions.generate", "captions"),
        ("workers.webhooks.deliver", "default"),
        ("workers.emails.send_templated_email", "default"),
    ],
)
def test_celery_routes(task: str, queue: str) -> None:
    route = celery_app.amqp.router.route({}, task)
    assert route["queue"].name == queue


def test_celery_eager_ping() -> None:
    from workers.maintenance import ping

    assert ping.delay().get(timeout=1) == "pong"


def test_beat_schedule_tasks_exist() -> None:
    celery_app.loader.import_default_modules()
    for entry in celery_app.conf.beat_schedule.values():
        assert entry["task"] in celery_app.tasks


@pytest.mark.django_db(transaction=True)
async def test_websocket_rejects_anonymous() -> None:
    communicator = WebsocketCommunicator(NotificationsConsumer.as_asgi(), "/ws/notifications/")
    communicator.scope["user"] = AnonymousUser()
    connected, code = await communicator.connect()
    assert not connected
    assert code == CLOSE_UNAUTHENTICATED


@pytest.mark.django_db(transaction=True)
async def test_websocket_receives_org_events() -> None:
    from apps.accounts.factories import MembershipFactory

    membership = await database_sync_to_async(MembershipFactory)()
    user: User = membership.user
    org: Organization = membership.organization

    communicator = WebsocketCommunicator(NotificationsConsumer.as_asgi(), "/ws/notifications/")
    communicator.scope["user"] = user
    connected, _ = await communicator.connect()
    assert connected
    hello = await communicator.receive_json_from()
    assert hello == {"type": "hello", "organizations": [str(org.pk)]}

    await communicator.send_json_to({"type": "ping"})
    assert await communicator.receive_json_from() == {"type": "pong"}

    await database_sync_to_async(notify_org)(org.pk, {"type": "video.progress", "percent": 42})
    assert await communicator.receive_json_from() == {"type": "video.progress", "percent": 42}
    await communicator.disconnect()
