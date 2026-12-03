"""Create a demo organization with sign-in-ready users.

Idempotent: running it twice leaves one copy of everything. Each build phase extends it (a sample
library in phase 4, player profiles, watermarks, captions and an API key in phase 5, analytics and piracy events in phase 7, a live stream in phase 8).

    python manage.py seed_demo
"""

from __future__ import annotations

from datetime import timedelta
from typing import Any

from allauth.account.models import EmailAddress
from django.conf import settings
from django.core.management.base import BaseCommand, CommandError, CommandParser
from django.db import transaction
from django.utils import timezone

from apps.accounts.models import Invitation, Membership, Organization, User
from apps.accounts.services import create_organization, default_org_name
from apps.billing.models import Subscription
from apps.billing.plans import plan_terms
from apps.core import audit
from apps.core.roles import Role
from apps.core.tenancy import tenant_context

DEMO_PASSWORD = "vaultstream-demo-2026"  # noqa: S105 - demo data, refused outside DEBUG
DEMO_ORG_SLUG = "demo-academy"


class Command(BaseCommand):
    help = "Create (or refresh) the demo organization and users."

    def add_arguments(self, parser: CommandParser) -> None:
        parser.add_argument(
            "--allow-production",
            action="store_true",
            help="Run even when DEBUG is off. Never use on a real production database.",
        )

    @transaction.atomic
    def handle(self, *args: Any, **options: Any) -> None:
        if not settings.DEBUG and not options["allow_production"]:
            raise CommandError("seed_demo only runs with DEBUG=True (pass --allow-production).")

        domain = settings.BRAND_INFO["domain"]
        org, _ = Organization.objects.get_or_create(
            slug=DEMO_ORG_SLUG, defaults={"name": "Demo Academy"}
        )

        people = [
            (f"demo@{domain}", "Dana Demo", Role.OWNER, True),
            (f"uploader@{domain}", "Uma Uploader", Role.UPLOADER, False),
            (f"analyst@{domain}", "Ari Analyst", Role.ANALYST, False),
        ]
        for email, name, role, is_staff in people:
            user, created = User.objects.get_or_create(
                email=email, defaults={"full_name": name, "is_staff": is_staff}
            )
            if created:
                user.set_password(DEMO_PASSWORD)
                user.save(update_fields=["password"])
            Membership.objects.update_or_create(
                organization=org, user=user, defaults={"role": role}
            )
            # Email verification is mandatory, so demo addresses start verified.
            EmailAddress.objects.update_or_create(
                user=user, email=email, defaults={"verified": True, "primary": True}
            )

        self._subscription(org)

        owner = User.objects.get(email=f"demo@{domain}")
        if not Invitation.objects.pending().filter(organization=org).exists():
            invite = Invitation(
                organization=org, email=f"new.editor@{domain}", role=Role.ADMIN, invited_by=owner
            )
            invite.issue_token()  # the link is never sent; the row shows a pending invite
            invite.save()
        with tenant_context(org):
            audit.record(organization=org, actor=owner, action="demo.seeded")
        self._library(org, owner)
        api_secret = self._playback(org, owner)

        trial_email = f"trial@{domain}"
        self._trial_user(trial_email)

        self.stdout.write(self.style.SUCCESS(f"Demo organization: {org.name} ({org.pk})"))
        for email, _name, role, _staff in people:
            self.stdout.write(f"  {role:<9} {email}  password: {DEMO_PASSWORD}")
        self.stdout.write(f"  {'trial':<9} {trial_email}  password: {DEMO_PASSWORD}  (own org)")
        if api_secret:
            self.stdout.write(f"  API key (OTP creator, shown once): {api_secret}")

    def _trial_user(self, email: str) -> None:
        """A user who signed up on their own: own organization, free trial running."""
        user, created = User.objects.get_or_create(
            email=email, defaults={"full_name": "Tara Trial"}
        )
        if created:
            user.set_password(DEMO_PASSWORD)
            user.save(update_fields=["password"])
        EmailAddress.objects.update_or_create(
            user=user, email=email, defaults={"verified": True, "primary": True}
        )
        if not Membership.objects.filter(user=user).exists():
            create_organization(user, default_org_name(user))

    def _subscription(self, org: Organization) -> None:
        """A year of the Growth plan, so every dashboard feature is unlocked in the demo."""
        terms = plan_terms("growth")
        now = timezone.now()
        with tenant_context(org):
            Subscription.objects.update_or_create(
                organization=org,
                kind=Subscription.Kind.VOD,
                status=Subscription.Status.ACTIVE,
                defaults={
                    "plan_id": terms.plan_id,
                    "starts_at": now,
                    "expires_at": now + timedelta(days=365),
                    "bandwidth_gb": terms.bandwidth_gb,
                    "storage_gb": terms.storage_gb,
                    "seats": terms.seats,
                },
            )

    def _library(self, org: Organization, owner: User) -> None:
        """Folders, tags and videos in every status. These rows have no media behind them: upload
        a real file to see processing (see README "Video library")."""
        from apps.videos.models import Folder, Video, VideoStatus
        from apps.videos.services import resolve_tags

        mb = 1024 * 1024
        now = timezone.now()
        with tenant_context(org):
            course, _ = Folder.objects.get_or_create(name="Video security basics", parent=None)
            module1, _ = Folder.objects.get_or_create(name="Module 1", parent=course)
            module2, _ = Folder.objects.get_or_create(name="Module 2", parent=course)
            marketing, _ = Folder.objects.get_or_create(name="Marketing", parent=None)
            ready = VideoStatus.READY
            rows: list[tuple[str, Folder | None, str, float, list[str], int, int]] = [
                ("Welcome to Demo Academy", None, ready, 134, ["welcome"], 412, 30),
                ("Why videos leak", module1, ready, 760, ["course", "security"], 1480, 21),
                ("Watermarks that follow the viewer", module1, ready, 612, ["course"], 1210, 14),
                ("Locking playback to your domain", module2, VideoStatus.PROCESSING, 545,
                 ["course"], 690, 2),
                ("Draft recording", module2, VideoStatus.FAILED, 0, [], 85, 1),
                ("Spring launch teaser", marketing, ready, 48, ["marketing"], 96, 9),
                ("Old webinar (2024)", None, ready, 2710, ["webinar"], 2300, 40),
            ]  # fmt: skip
            for title, folder, status, duration, tags, size_mb, days_ago in rows:
                created = now - timedelta(days=days_ago, hours=3)
                video, made = Video.objects.get_or_create(
                    title=title,
                    defaults={
                        "folder": folder,
                        "status": status,
                        "progress": 100 if status == ready else 46 if duration else 0,
                        "duration": duration or None,
                        "width": 1920 if duration else None,
                        "height": 1080 if duration else None,
                        "source_filename": title.lower().replace(" ", "-") + ".mp4",
                        "source_size": size_mb * mb,
                        "storage_bytes": size_mb * mb * 3 if status == ready else 0,
                        "created_by": owner,
                        "uploaded_at": created,
                        "ready_at": created + timedelta(minutes=9) if status == ready else None,
                    },
                )
                if not made:
                    continue
                if status == VideoStatus.FAILED:
                    video.error_code = "unsupported_source"
                    video.error_message = "No video stream found in this file."
                if title.startswith("Old webinar"):
                    video.deleted_at, video.deleted_by = now - timedelta(days=2), owner
                video.save()
                Video.unscoped.filter(pk=video.pk).update(created_at=created)
                video.tags.set(resolve_tags(org, tags))

    def _playback(self, org: Organization, owner: User) -> str | None:
        """A default player, a watermark template, chapters and captions on the welcome video, and
        an API key for trying the OTP API. Returns the key's secret when it was just created."""
        from apps.developers.models import ApiKey, ApiKeyLevel
        from apps.developers.services import create_key
        from apps.playback.models import PlayerProfile, WatermarkTemplate
        from apps.videos.models import Chapter, Subtitle, Video

        with tenant_context(org):
            if not PlayerProfile.objects.exists():
                PlayerProfile.objects.create(
                    name="Course player",
                    is_default=True,
                    options={"primaryColor": "#14B8A6", "captionSearch": True, "autoResume": "ask"},
                )
                PlayerProfile.objects.create(
                    name="Marketing (minimal)",
                    options={
                        "primaryColor": "#6366F1",
                        "skipButtons": False,
                        "speedControl": False,
                        "chapters": False,
                        "endScreen": {
                            "enabled": True,
                            "text": "Want the full course?",
                            "buttonLabel": "See plans",
                            "buttonUrl": f"https://{settings.BRAND_INFO['domain']}/pricing",
                        },
                    },
                )
            WatermarkTemplate.objects.get_or_create(
                name="Viewer email (moving)",
                defaults={
                    "layers": [
                        {"type": "moving", "text": "{email} · {ip}", "color": "#FFFFFF",
                         "opacity": 0.5, "size": 15, "interval": 5000, "skip": 0},
                        {"type": "static", "text": "Demo Academy", "color": "#FFFFFF",
                         "opacity": 0.35, "size": 13, "x": 0.03, "y": 0.04},
                    ]
                },
            )  # fmt: skip
            welcome = Video.objects.filter(title="Welcome to Demo Academy").first()
            if welcome is not None and not Chapter.objects.filter(video=welcome).exists():
                for start, title in [(0, "Introduction"), (32, "Your library"), (88, "Next steps")]:
                    Chapter.objects.create(video=welcome, start=start, title=title)
            if welcome is not None and not Subtitle.objects.filter(video=welcome).exists():
                Subtitle.objects.create(
                    video=welcome,
                    language="en",
                    label="English",
                    source=Subtitle.Source.MANUAL,
                    is_default=True,
                    cues=[
                        {"start": 0.5, "end": 4.0, "text": "Welcome to Demo Academy."},
                        {"start": 4.2, "end": 8.5, "text": "Every lesson here is encrypted."},
                        {"start": 9.0, "end": 13.0, "text": "Let's start with your library."},
                    ],
                )
            if ApiKey.objects.filter(name="Demo server", revoked_at=None).exists():
                return None
            return create_key(org, "Demo server", ApiKeyLevel.OTP_CREATOR, owner).secret
