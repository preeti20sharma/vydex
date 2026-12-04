import pytest
from django.core.management import CommandError, call_command
from django.db import IntegrityError
from django.test.utils import override_settings

from apps.accounts.factories import MembershipFactory
from apps.accounts.models import Membership, Organization, User
from apps.core.models import AuditLog

pytestmark = pytest.mark.django_db


def test_email_is_the_login_and_lowercased() -> None:
    user = User.objects.create_user("Ada@Example.COM", "a-long-password")
    assert user.email == "ada@example.com"
    assert user.check_password("a-long-password")
    assert user.display_name == "ada"


def test_create_superuser() -> None:
    admin = User.objects.create_superuser("root@example.com", "a-long-password")
    assert admin.is_staff
    assert admin.is_superuser


def test_email_required() -> None:
    with pytest.raises(ValueError, match="Email is required"):
        User.objects.create_user("", "x")


def test_org_slug_is_unique() -> None:
    a = Organization.objects.create(name="Same Name")
    b = Organization.objects.create(name="Same Name")
    assert a.slug == "same-name"
    assert b.slug.startswith("same-name-")


def test_one_membership_per_user_and_org(org: Organization, owner: User) -> None:
    with pytest.raises(IntegrityError):
        MembershipFactory(organization=org, user=owner)


@override_settings(DEBUG=True)
def test_seed_demo_is_idempotent() -> None:
    call_command("seed_demo")
    call_command("seed_demo")
    org = Organization.objects.get(slug="demo-academy")
    assert Membership.objects.filter(organization=org).count() == 3
    owner = User.objects.get(email="demo@vaultstream.dev")
    assert owner.check_password("vaultstream-demo-2026")
    assert AuditLog.unscoped.filter(organization=org, action="demo.seeded").count() == 2
    from apps.developers.models import ApiUsageDaily, Webhook, WebhookDelivery
    from apps.playback.models import Policy

    assert Policy.unscoped.filter(organization=org).count() == 1
    hook = Webhook.unscoped.get(organization=org)
    assert not hook.active
    assert hook.url.startswith("https://example.com/")
    assert WebhookDelivery.unscoped.filter(webhook=hook).count() == 4
    assert ApiUsageDaily.unscoped.filter(organization=org).count() == 30


def test_seed_demo_refuses_without_debug() -> None:
    with pytest.raises(CommandError):
        call_command("seed_demo")
