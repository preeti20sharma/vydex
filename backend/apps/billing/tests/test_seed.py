"""The demo data Phase 9 adds to ``seed_demo``."""

from __future__ import annotations

import pytest
from django.core.management import call_command
from django.test import override_settings

from apps.accounts.models import Organization
from apps.billing import metering
from apps.billing.models import Invoice, Subscription, TopUp, UsageDaily
from apps.support.models import Ticket

pytestmark = pytest.mark.django_db


@override_settings(DEBUG=True)
def test_seed_has_billing_history_usage_and_tickets() -> None:
    call_command("seed_demo")
    call_command("seed_demo")
    org = Organization.objects.get(slug="demo-academy")
    invoices = Invoice.unscoped.filter(organization=org)
    assert invoices.filter(status="paid").count() == 4
    assert invoices.filter(status="open").count() == 1
    numbers = list(invoices.values_list("number", flat=True))
    assert len(set(numbers)) == 5
    growth = Subscription.unscoped.get(organization=org, kind="vod", status="active")
    assert growth.plan_id == "growth"
    assert TopUp.unscoped.filter(subscription=growth).count() == 1
    assert UsageDaily.unscoped.filter(organization=org).count() == 60
    bandwidth = metering.meters(growth)[0]
    assert bandwidth.limit == 400 * 1024**3
    assert 78 <= (bandwidth.percent or 0) < 90
    assert [w["threshold"] for w in metering.warnings(org)] == [80]
    assert Ticket.unscoped.filter(organization=org).count() == 2
