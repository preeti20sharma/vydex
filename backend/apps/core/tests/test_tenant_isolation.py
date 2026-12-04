"""Cross-tenant walk: every dashboard (``/api/app/``) and public (``/v1/``) URL pattern, called by a
second organization with the first organization's object ids, in every method.

Organization A is Demo Academy from ``seed_demo``, which has a row of nearly every kind. B is a
fresh organization on the trial, with an owner signed in to the dashboard and an editor API key.

For each pattern with parameters, A's ids must:
- answer GET with 403, 404 or 405;
- answer every method exactly as a made-up id does (so no answer reveals that the id exists),
  and never with a 2xx.

Patterns without parameters (lists) must not mention any of A's identifiers. Finally no row of A
may have changed. A new URL pattern fails the test until it is mapped below (or skipped with a
reason), so new endpoints are walked too.
"""

from __future__ import annotations

import json
import re
from collections.abc import Iterator
from typing import Any

import pytest
from django.apps import apps
from django.core.cache import cache
from django.core.management import call_command
from django.db.models import Max
from django.test import override_settings
from django.urls import URLPattern, URLResolver, get_resolver
from rest_framework.test import APIClient

from apps.accounts.models import Invitation, Membership, Organization, User
from apps.billing.services import start_trial
from apps.core.models import TenantModel
from apps.core.roles import Role
from apps.developers.services import create_key

pytestmark = pytest.mark.django_db

METHODS = ("get", "post", "put", "patch", "delete")
BOGUS_INT = "987654321"
BOGUS_STR = "zz9nosuchid9zz"

# Capability URLs: the token in the path is the credential (a playback session or an invitation),
# not an organization's object id, so there is nothing tenant-scoped to swap in.
SKIPPED = {
    "api/app/invitations/<str:token>/": "invitation token is the credential",
    "api/app/invitations/<str:token>/accept/": "invitation token is the credential",
    "v1/playback/media/<str:token>/<path:path>": "playback session token is the credential",
    "v1/playback/captions/<str:token>/<int:subtitle_id>.vtt": "session token is the credential",
    "license/v1/keys/<str:kid>": "playback session token is the credential",
}


def _walk(patterns: list[Any], prefix: str = "") -> Iterator[str]:
    for p in patterns:
        if isinstance(p, URLResolver):
            yield from _walk(p.url_patterns, prefix + str(p.pattern))
        elif isinstance(p, URLPattern):
            yield prefix + str(p.pattern)


def _routes() -> list[str]:
    return sorted(
        {r for r in _walk(get_resolver().url_patterns) if r.startswith(("api/app/", "v1/"))}
    )


def _ids(org: Organization) -> dict[str, Any]:
    """One object of A per kind, by the route that addresses it."""
    from apps.analytics.models import BlockedEntity, WatchTimeRule
    from apps.billing.models import Invoice
    from apps.developers.models import ApiKey, Webhook, WebhookDelivery
    from apps.live.models import ChatMessage, LiveStream, Poll
    from apps.playback.models import PlayerProfile, Policy, QuickEmbed, WatermarkTemplate
    from apps.support.models import Ticket
    from apps.videos.models import Folder, Subtitle, Video

    def one(model: Any, **filters: Any) -> Any:
        row = model.unscoped.filter(organization=org, **filters).order_by("pk").first()
        assert row is not None, f"seed_demo has no {model.__name__} for the walk"
        return row

    video = one(Video, title="Welcome to Demo Academy")
    subtitle = one(Subtitle, video=video)
    stream = one(LiveStream, title="Office hours (sample)")
    message = one(ChatMessage, stream=stream)
    if not QuickEmbed.unscoped.filter(organization=org).exists():
        from apps.core.tenancy import tenant_context
        from apps.playback.services import ClaimInput, create_quick_embed

        owner = User.objects.get(email="demo@vaultstream.dev")
        with tenant_context(org):
            create_quick_embed(
                org, video, label="walk", days=7, given=ClaimInput(), user=owner, request=None
            )
    from apps.accounts.models import DataExport

    export = DataExport.unscoped.create(organization=org, status=DataExport.Status.READY)
    return {
        "video_id": video.public_id,
        "stream_id": stream.public_id,
        "message_id": message.pk,
        "author_id": message.author_key,
        "poll_id": one(Poll, stream=stream).pk,
        "folder_id": one(Folder).pk,
        "policy_id": one(Policy).pk,
        "file_id": f"subtitle_{subtitle.pk}",
        "user_id": "learner-0142",
        "pk": {
            "team/members/": Membership.objects.filter(organization=org).order_by("pk")[0].pk,
            "team/invitations/": Invitation.objects.filter(organization=org).order_by("pk")[0].pk,
            "folders/": one(Folder).pk,
            "player-profiles/": one(PlayerProfile).pk,
            "policies/": one(Policy).pk,
            "watermark-templates/": one(WatermarkTemplate).pk,
            "embeds/": one(QuickEmbed).pk,
            "subtitles/": subtitle.pk,
            "developers/keys/": one(ApiKey).pk,
            "developers/webhooks/": one(Webhook).pk,
            "developers/webhook-deliveries/": one(WebhookDelivery).pk,
            "piracy/blocks/": one(BlockedEntity).pk,
            "piracy/watch-rules/": one(WatchTimeRule).pk,
            "billing/invoices/": one(Invoice, status="open").pk,
            "billing/staff/invoices/": one(Invoice, status="open").pk,
            "support/tickets/": one(Ticket).pk,
            "organization/exports/": export.pk,
        },
    }


PARAM = re.compile(r"<(?:(?P<conv>\w+):)?(?P<name>\w+)>")


def _fill(route: str, ids: dict[str, Any], bogus: bool) -> str:
    def value(match: re.Match[str]) -> str:
        name, conv = match.group("name"), match.group("conv") or "str"
        if bogus:
            return BOGUS_INT if conv == "int" else BOGUS_STR
        if name == "pk":
            before = route[: match.start()]
            for suffix, pk in ids["pk"].items():
                if before.endswith(suffix):
                    return str(pk)
            raise AssertionError(f"No object of A mapped for {route}: add it to _ids()")
        if name not in ids:
            raise AssertionError(f"No object of A mapped for <{name}> in {route}")
        return str(ids[name])

    return "/" + PARAM.sub(value, route)


def _snapshot(org: Organization) -> dict[str, tuple[int, Any]]:
    state = {}
    for model in apps.get_models():
        if issubclass(model, TenantModel):
            rows = model.unscoped.filter(organization=org)
            state[model.__name__] = (rows.count(), rows.aggregate(m=Max("updated_at"))["m"])
    return state


def _call(client: APIClient, method: str, path: str) -> int:
    cache.clear()  # rate-limit buckets: a 429 would hide the real answer
    if method in ("get", "delete"):
        return int(getattr(client, method)(path).status_code)
    return int(getattr(client, method)(path, {}, format="json").status_code)


@override_settings(DEBUG=True)
def test_second_organization_cannot_reach_any_object_of_the_first() -> None:
    call_command("seed_demo")
    a = Organization.objects.get(slug="demo-academy")
    ids = _ids(a)

    b = Organization.objects.create(name="Rival Media", slug="rival-media")
    start_trial(b)
    b_owner = User.objects.create_user(email="owner@rival.test", password="x" * 12)
    b_owner.is_staff = False
    b_owner.save()
    Membership.objects.create(organization=b, user=b_owner, role=Role.OWNER)
    dashboard = APIClient()
    dashboard.force_login(b_owner)
    public = APIClient()
    public.credentials(HTTP_AUTHORIZATION=f"Apisecret {create_key(b, 'k', 'editor', None).secret}")

    before = _snapshot(a)
    problems: list[str] = []
    walked = 0
    for route in _routes():
        if route in SKIPPED:
            continue
        client = public if route.startswith("v1/") else dashboard
        if not PARAM.search(route):
            if route.startswith("v1/") and route.rstrip("/") in ("v1", "v1/openapi.json"):
                continue
            cache.clear()
            response = client.get("/" + route)
            text = response.content.decode(errors="replace")
            for name in ("video_id", "stream_id"):
                if str(ids[name]) in text:
                    problems.append(f"GET /{route} lists A's {name} {ids[name]}")
            if "Demo Academy" in text:
                problems.append(f"GET /{route} mentions A's organization")
            continue
        real, fake = _fill(route, ids, bogus=False), _fill(route, ids, bogus=True)
        for method in METHODS:
            walked += 1
            got, baseline = _call(client, method, real), _call(client, method, fake)
            if 200 <= got < 300:
                problems.append(f"{method.upper()} {real} -> {got} (reached A's object)")
            elif method == "get" and got not in (403, 404, 405):
                problems.append(f"GET {real} -> {got}, expected 403 or 404")
            elif got != baseline:
                problems.append(f"{method.upper()} {real} -> {got} but a made-up id -> {baseline}")

    # The dashboard's org switch header can't select an organization the user isn't in.
    response = dashboard.get(f"/api/app/videos/{ids['video_id']}/", HTTP_X_ORGANIZATION=str(a.pk))
    if response.status_code not in (403, 404):
        problems.append(f"X-Organization: A -> {response.status_code}")

    after = _snapshot(a)
    changed = {k: (before[k], after[k]) for k in before if before[k] != after[k]}
    assert not changed, f"A's rows changed: {json.dumps(changed, default=str)}"
    assert walked > 300, walked  # the walk really covered the API
    assert not problems, "\n".join(problems)
