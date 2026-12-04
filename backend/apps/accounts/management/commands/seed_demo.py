"""Create a demo organization with sign-in-ready users.

Idempotent: running it twice leaves one copy of everything. Each build phase extends it (a sample
library in phase 4, player profiles, watermarks, captions and an API key in phase 5, a security
policy, an inactive webhook with delivery history and API usage in phase 6, analytics events,
piracy findings, blocks and a watch-time rule in phase 7, a live plan and sample streams in phase
8).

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
LIVE_TEST_STREAM = "Studio test stream"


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
        self._developers(org, owner)
        analytics = self._analytics(org, owner)
        stream_key = self._live(org, owner)

        trial_email = f"trial@{domain}"
        self._trial_user(trial_email)

        self.stdout.write(self.style.SUCCESS(f"Demo organization: {org.name} ({org.pk})"))
        for email, _name, role, _staff in people:
            self.stdout.write(f"  {role:<9} {email}  password: {DEMO_PASSWORD}")
        self.stdout.write(f"  {'trial':<9} {trial_email}  password: {DEMO_PASSWORD}  (own org)")
        if api_secret:
            self.stdout.write(f"  API key (OTP creator, shown once): {api_secret}")
        self.stdout.write(f"  Analytics: {analytics}")
        if stream_key:
            self.stdout.write(f'  Stream key for "{LIVE_TEST_STREAM}" (shown once): {stream_key}')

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

    def _developers(self, org: Organization, owner: User) -> None:
        """A security policy, an inactive webhook to a placeholder URL with a few past
        deliveries, and 30 days of API usage for the demo key."""
        from apps.developers.models import (
            ApiKey,
            ApiUsageDaily,
            DeliveryStatus,
            Webhook,
            WebhookDelivery,
        )
        from apps.developers.webhooks import SAMPLE_VIDEO, new_message_id, new_secret
        from apps.license.keys import encrypt_text
        from apps.playback.models import Policy, WatermarkTemplate

        now = timezone.now()
        with tenant_context(org):
            template = WatermarkTemplate.objects.filter(name="Viewer email (moving)").first()
            Policy.objects.get_or_create(
                name="Course pages",
                defaults={
                    "description": "Demo Academy's LMS only, 10-minute OTPs, viewer watermark",
                    "ttl": 600,
                    "domains": ["academy.example.com", "*.academy.example.com"],
                    "ip_geo": {},
                    "watermark_template": template,
                },
            )
            hook_url = "https://example.com/webhooks/vaultstream"
            if not Webhook.objects.filter(url=hook_url).exists():
                hook = Webhook.objects.create(
                    url=hook_url,
                    events=["video:ready", "video:error", "video:deleted", "caption:generated"],
                    description="Demo endpoint (placeholder URL, switched off)",
                    active=False,
                    secret_encrypted=encrypt_text(new_secret()),
                    created_by=owner,
                    last_success_at=now - timedelta(days=2),
                    last_failure_at=now - timedelta(days=1),
                )
                history = [
                    ("video:ready", DeliveryStatus.SUCCEEDED, 1, 200, '{"received":true}', 3),
                    ("video:error", DeliveryStatus.FAILED, 13, 503, "Service Unavailable", 2),
                    ("video:ready", DeliveryStatus.SUCCEEDED, 2, 204, "", 2),
                    ("video:deleted", DeliveryStatus.SUCCEEDED, 1, 200, "ok", 1),
                ]
                for event, status, attempts, code, body, days_ago in history:
                    payload = {
                        **SAMPLE_VIDEO,
                        "status": "failed" if event == "video:error" else "ready",
                    }
                    delivery = WebhookDelivery.objects.create(
                        webhook=hook,
                        message_id=new_message_id(),
                        event=event,
                        payload={
                            "hookId": hook.pk,
                            "event": event,
                            "time": int((now - timedelta(days=days_ago)).timestamp()),
                            "payload": payload,
                        },
                        status=status,
                        attempts=attempts,
                        response_code=code,
                        response_body=body,
                        duration_ms=180 + 40 * attempts,
                        last_attempt_at=now - timedelta(days=days_ago),
                    )
                    WebhookDelivery.objects.filter(pk=delivery.pk).update(
                        created_at=now - timedelta(days=days_ago, hours=1)
                    )
            key = ApiKey.objects.filter(name="Demo server", revoked_at=None).first()
            if key is not None and not ApiUsageDaily.objects.filter(api_key=key).exists():
                today = now.date()
                for i in range(30):
                    day = today - timedelta(days=29 - i)
                    weekday = day.weekday() < 5
                    requests = (900 if weekday else 300) + 37 * (i % 7) + 11 * i
                    ApiUsageDaily.objects.create(
                        api_key=key,
                        date=day,
                        requests=requests,
                        errors=requests // 60 + (i % 3),
                        throttled=4 if i in {9, 23} else 0,
                    )

    def _analytics(self, org: Organization, owner: User) -> str:
        """30 days of playback and security events, piracy findings at every priority, a few
        blocks and a watch-time rule (``apps.analytics.seed``)."""
        from apps.analytics.seed import seed

        try:
            with transaction.atomic():
                return seed(org, owner)
        except Exception as exc:  # ClickHouse down or not migrated: the rest still seeds
            if getattr(settings, "ANALYTICS_STORE", "sql") != "clickhouse":
                raise
            return (
                f"skipped ({exc.__class__.__name__}): start ClickHouse and run "
                "`manage.py analytics_migrate`, then seed again"
            )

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

    def _live(self, org: Organization, owner: User) -> str | None:
        """A Live Growth subscription and four streams: a sample that looks live (health, chat,
        an open poll, a draft quiz; it refuses real encoders), a stream to try with OBS, a
        scheduled one, and a past one whose recording is in the "Live recordings" folder.
        Returns the OBS stream's key when it was just created."""
        from apps.billing.plans import load_plans
        from apps.live import encoding
        from apps.live.models import (
            ChatMessage,
            ChatMode,
            LiveSession,
            LiveStatus,
            LiveStream,
            Poll,
            PollVote,
        )
        from apps.videos.models import Folder, Video, VideoStatus

        now = timezone.now()
        live_plan = next(
            p for p in load_plans()["catalogs"]["live"]["plans"] if p["id"] == "live-growth"
        )
        limits = live_plan.get("limits") or {}
        with tenant_context(org):
            Subscription.objects.update_or_create(
                organization=org,
                kind=Subscription.Kind.LIVE,
                status=Subscription.Status.ACTIVE,
                defaults={
                    "plan_id": "live-growth",
                    "starts_at": now,
                    "expires_at": now + timedelta(days=365),
                    "bandwidth_gb": int(limits.get("bandwidthGB") or 0),
                    "storage_gb": int(limits.get("storageGB") or 0),
                    "seats": int(limits.get("seats") or 1),
                },
            )

            def stream(title: str, **fields: Any) -> tuple[LiveStream, str | None]:
                found = LiveStream.objects.filter(title=title).first()
                if found is not None:
                    return found, None
                key = encoding.new_stream_key()
                made = LiveStream.objects.create(
                    title=title,
                    key_hash=encoding.key_hash(key),
                    key_hint=encoding.key_hint(key),
                    created_by=owner,
                    record=True,
                    dvr_enabled=True,
                    **fields,
                )
                return made, key

            # 1. The sample: looks live in the dashboard (no encoder, no media).
            sample, _ = stream(
                "Office hours (sample)",
                description="A sample broadcast: health, chat and polls without an encoder.",
                status=LiveStatus.LIVE,
                is_sample=True,
                started_at=now - timedelta(minutes=42),
                slow_mode_seconds=5,
            )
            if not LiveSession.objects.filter(stream=sample).exists():
                started = now - timedelta(minutes=42)
                session = LiveSession.objects.create(
                    stream=sample,
                    started_at=started,
                    source_type="rtmpConn",
                    source_info={"width": 1920, "height": 1080, "fps": 30.0,
                                 "videoCodec": "h264", "audioCodec": "aac", "hasAudio": True,
                                 "keyframeInterval": 2.0},
                    transcoder_runs=1,
                    ladder=[{"name": r.name, "width": r.width, "height": r.height}
                            for r in encoding.ladder(1920, 1080)],
                    record=True,
                    peak_viewers=58,
                )  # fmt: skip
                session.prefix = f"live/{sample.pk}/{session.pk}/"
                samples = []
                for i in range(90):
                    at = now - timedelta(seconds=10 * (89 - i))
                    dip = 55 <= i <= 58
                    samples.append(
                        {
                            "at": at.isoformat().replace("+00:00", "Z"),
                            "bitrate_kbps": 2100 if dip else 4400 + (i * 37) % 300,
                            "fps": 24.0 if dip else 30.0,
                            "keyframe_interval": 2.0,
                            "readers": 1,
                            "viewers": min(58, 12 + i // 2),
                            "speed": 1.0,
                            "issues": ["low_fps"] if dip else [],
                            "status": "warning" if dip else "good",
                        }
                    )
                session.health = samples
                session.last_health_at = now
                session.save()
                lines = [
                    ("Priya", "Hi everyone! Audio is clear here."),
                    ("Marco", "Will the recording be available after?"),
                    ("Dana Demo", "Yes, it lands in Live recordings when we finish."),
                    ("Lena", "Can you show the watermark settings again?"),
                    ("Sam", "Great session so far"),
                ]
                for n, (name, text) in enumerate(lines):
                    mod = name == "Dana Demo"
                    message = ChatMessage.objects.create(
                        stream=sample,
                        session=session,
                        author_key=("m" + "0" * 15) if mod else f"{n + 1:016x}",
                        author_name=name,
                        role=ChatMessage.Role.MODERATOR if mod else ChatMessage.Role.VIEWER,
                        text=text,
                    )
                    ChatMessage.unscoped.filter(pk=message.pk).update(
                        created_at=started + timedelta(minutes=5 + 6 * n)
                    )
                poll = Poll.objects.create(
                    stream=sample,
                    question="How is the pace so far?",
                    options=["Too slow", "Just right", "Too fast"],
                    status=Poll.Status.OPEN,
                    opened_at=now - timedelta(minutes=3),
                    created_by=owner,
                )
                for n, option in enumerate([1] * 14 + [0] * 3 + [2] * 5):
                    PollVote.objects.create(poll=poll, voter_key=f"{n + 100:016x}", option=option)
                Poll.objects.create(
                    stream=sample,
                    kind=Poll.Kind.QUIZ,
                    question="Which key level can mint OTPs?",
                    options=["viewer", "otpCreator", "None of them"],
                    correct_option=1,
                    created_by=owner,
                )

            # 2. A real stream to point OBS at (local MediaMTX).
            _, key = stream(LIVE_TEST_STREAM, chat_mode=ChatMode.ANONYMOUS)

            # 3. Scheduled.
            stream(
                "Spring launch Q&A",
                status=LiveStatus.SCHEDULED,
                scheduled_at=now + timedelta(days=3, hours=2),
                chat_mode=ChatMode.AUTHENTICATED,
            )

            # 4. Past, with its recording as a video.
            past, _ = stream(
                "Webinar: protecting course videos",
                status=LiveStatus.ENDED,
                started_at=now - timedelta(days=2, hours=1),
                ended_at=now - timedelta(days=2),
                end_reason="stopped",
            )
            if not LiveSession.objects.filter(stream=past).exists():
                folder = Folder.objects.filter(
                    parent=None, name__iexact="Live recordings"
                ).first() or Folder.objects.create(name="Live recordings", parent=None)
                started = past.started_at or now - timedelta(days=2, hours=1)
                ended = past.ended_at or now - timedelta(days=2)
                video = Video.objects.create(
                    title=f"{past.title} ({started:%Y-%m-%d %H:%M} UTC)",
                    folder=folder,
                    status=VideoStatus.READY,
                    progress=100,
                    duration=3600,
                    width=1920,
                    height=1080,
                    source_filename="recording.mp4",
                    source_size=900 * 1024 * 1024,
                    storage_bytes=2700 * 1024 * 1024,
                    created_by=owner,
                    uploaded_at=ended,
                    ready_at=ended + timedelta(minutes=14),
                    params={"liveStreamId": past.public_id},
                )
                session = LiveSession.objects.create(
                    stream=past,
                    status=LiveSession.Status.ENDED,
                    started_at=started,
                    ended_at=ended,
                    end_reason="stopped",
                    transcoder_runs=1,
                    record=True,
                    peak_viewers=214,
                    recording_status=LiveSession.Recording.READY,
                    segments_deleted_at=ended + timedelta(hours=24),
                    video=video,
                )
                session.prefix = f"live/{past.pk}/{session.pk}/"
                session.save(update_fields=["prefix"])
        return key
