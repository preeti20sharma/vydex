"""Prepare a target for the Locust load test (see loadtest/README.md).

Creates, in the demo organization (run ``seed_demo`` first):

- ``--keys`` API keys at the OTP-creator level, named ``Load test 1..n``. Earlier load-test keys
  are revoked, so their secrets never pile up. Each key has its own OTP token bucket
  (``API_OTP_RATE_PER_MINUTE``, 6,000 a minute by default), so 1,000 OTPs a second needs at least
  10 keys; the default is 20.
- With ``--fake-media`` (local runs without the media pipeline): a Ready video
  "Load test clip" with real, wrapped content keys but no files in storage. Session starts then
  exercise the full OTP, rules and session path; only the manifests would 404. On a target with
  real uploads, leave it out and pass ``--video`` ids of Ready videos instead.

Writes ``{"keys": [...], "videos": [...]}`` to ``--out`` (default ``loadtest/target.json`` at the
repo root) for ``loadtest/locustfile.py``. Refuses to run with ``DEBUG`` off unless
``--allow-production`` is given; never point it at a real customer database.

    python manage.py loadtest_setup --keys 20 --fake-media
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError, CommandParser
from django.db import transaction
from django.utils import timezone

from apps.accounts.models import Organization
from apps.core.tenancy import tenant_context

from .seed_demo import DEMO_ORG_SLUG

KEY_PREFIX = "Load test "
CLIP_TITLE = "Load test clip"


class Command(BaseCommand):
    help = "Create API keys (and optionally a playable test video) for the Locust load test."

    def add_arguments(self, parser: CommandParser) -> None:
        parser.add_argument("--keys", type=int, default=20)
        parser.add_argument("--fake-media", action="store_true")
        parser.add_argument("--video", action="append", default=[], help="Ready video id")
        parser.add_argument(
            "--out", default=str(Path(settings.BASE_DIR).parent / "loadtest" / "target.json")
        )
        parser.add_argument("--allow-production", action="store_true")

    @transaction.atomic
    def handle(self, *args: Any, **options: Any) -> None:
        from apps.developers.models import ApiKey, ApiKeyLevel
        from apps.developers.services import create_key
        from apps.videos.models import Video, VideoStatus

        if not settings.DEBUG and not options["allow_production"]:
            raise CommandError("loadtest_setup only runs with DEBUG=True (or --allow-production).")
        org = Organization.objects.filter(slug=DEMO_ORG_SLUG).first()
        if org is None:
            raise CommandError("Run seed_demo first.")
        if not 1 <= options["keys"] <= 200:
            raise CommandError("--keys must be between 1 and 200.")

        ApiKey.unscoped.filter(
            organization=org, name__startswith=KEY_PREFIX, revoked_at__isnull=True
        ).update(revoked_at=timezone.now())
        secrets = [
            create_key(org, f"{KEY_PREFIX}{i}", ApiKeyLevel.OTP_CREATOR, None).secret
            for i in range(1, options["keys"] + 1)
        ]

        videos = list(options["video"])
        if options["fake_media"]:
            with tenant_context(org):
                clip, _ = Video.objects.get_or_create(
                    title=CLIP_TITLE,
                    defaults={
                        "status": VideoStatus.READY,
                        "duration": 60,
                        "width": 1280,
                        "height": 720,
                        "progress": 100,
                        "ready_at": timezone.now(),
                    },
                )
            self._keys_for(org, clip)
            videos.append(clip.public_id)
        if not videos:
            raise CommandError("Pass --fake-media or at least one --video id.")

        out = Path(options["out"])
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps({"keys": secrets, "videos": videos}, indent=2))
        self.stdout.write(
            self.style.SUCCESS(f"{len(secrets)} keys and {len(videos)} video(s) written to {out}")
        )

    def _keys_for(self, org: Organization, video: Any) -> None:
        from apps.license.keys import generate_key, wrap
        from apps.license.models import ContentKey

        for package in ("hls", "dash"):
            if ContentKey.unscoped.filter(
                video=video, version=video.version, package=package
            ).exists():
                continue
            key = generate_key()
            encrypted, wrapping = wrap(key.key)
            ContentKey.unscoped.create(
                organization=org,
                video=video,
                version=video.version,
                package=package,
                kid=key.kid,
                encrypted_key=encrypted,
                wrapping=wrapping,
                iv=key.iv,
            )
