"""Orders, invoices, payment providers and subscription activation."""

from __future__ import annotations

from collections.abc import Callable
from datetime import timedelta
from decimal import Decimal
from typing import Any

import pytest
from django.core import mail
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import Organization, User
from apps.billing import services
from apps.billing.metering import add_months_dt
from apps.billing.models import Invoice, Order, Payment, Subscription, TopUp
from apps.billing.services import current_subscription, start_trial
from apps.core.roles import Role
from apps.core.tenancy import tenant_context

pytestmark = pytest.mark.django_db

BILLING = "/api/app/billing/"


def client_for(user: User) -> APIClient:
    client = APIClient()
    client.force_login(user)
    return client


def order(client: APIClient, **body: Any) -> Any:
    return client.post(f"{BILLING}orders/", {"type": "plan", **body}, format="json")


def pay(invoice_id: int, **kwargs: Any) -> Invoice:
    invoice = Invoice.unscoped.get(pk=invoice_id)
    return services.mark_paid(invoice, provider="manual", reference="BANK-1", **kwargs)


def give_plan(org: Organization, plan_id: str = "starter", **fields: Any) -> Subscription:
    """A paid plan in force, as if bought (and paid) a month ago."""
    now = timezone.now()
    defaults: dict[str, Any] = {
        "kind": Subscription.Kind.VOD,
        "plan_id": plan_id,
        "status": Subscription.Status.ACTIVE,
        "starts_at": now - timedelta(days=30),
        "expires_at": now + timedelta(days=60),
        "bandwidth_gb": 100,
        "storage_gb": 100,
        "seats": 2,
        "billing_period": "quarterly",
        "amount_paid": Decimal("72.00"),
    }
    defaults.update(fields)
    with tenant_context(org):
        Subscription.objects.filter(
            status__in=["trialing", "active"], kind=defaults["kind"]
        ).update(status="cancelled")
        return Subscription.objects.create(organization=org, **defaults)


# ----------------------------------------------------------------------------- new plan


def test_buying_a_plan_raises_an_invoice_that_activates_when_paid(
    owner_client: APIClient, org: Organization
) -> None:
    trial = start_trial(org)
    response = order(owner_client, catalog="vod", plan_id="growth", period="yearly")
    assert response.status_code == 201, response.json()
    data = response.json()
    assert data["checkout"]["status"] == "awaiting_payment"
    assert any("IBAN" in line for line in data["checkout"]["instructions"])
    invoice = data["invoice"]
    assert invoice["status"] == "open"
    assert invoice["number"].startswith(f"INV-{timezone.now().year}-")
    assert invoice["total"] == 588
    assert invoice["lines"][0]["description"] == "Growth plan, yearly"
    assert data["order"]["action"] == "new"
    # Nothing changes until it is paid; the owner got the invoice by email.
    assert current_subscription(org).pk == trial.pk  # type: ignore[union-attr]
    assert any("Invoice" in m.subject for m in mail.outbox)

    paid = pay(invoice["id"])
    assert paid.status == "paid"
    sub = current_subscription(org)
    assert sub is not None
    assert (sub.plan_id, sub.status, sub.billing_period) == ("growth", "active", "yearly")
    assert (sub.bandwidth_gb, sub.storage_gb, sub.seats) == (300, 300, 5)
    assert sub.amount_paid == Decimal("588.00")
    assert abs((sub.expires_at - add_months_dt(sub.starts_at, 12)).total_seconds()) < 1
    trial.refresh_from_db()
    assert (trial.status, trial.ended_reason) == ("cancelled", "converted")
    assert Payment.unscoped.filter(invoice_id=invoice["id"], kind="payment").count() == 1
    order_row = Order.unscoped.get(pk=data["order"]["id"])
    assert (order_row.status, order_row.subscription_id) == ("fulfilled", sub.pk)


def test_mark_paid_is_idempotent_and_void_invoices_cannot_be_paid(
    owner_client: APIClient, org: Organization
) -> None:
    start_trial(org)
    first = order(owner_client, catalog="vod", plan_id="starter", period="quarterly").json()
    pay(first["invoice"]["id"])
    pay(first["invoice"]["id"])
    assert Payment.unscoped.filter(invoice_id=first["invoice"]["id"]).count() == 1
    assert Subscription.unscoped.filter(organization=org, status="active").count() == 1

    second = order(owner_client, catalog="vod", plan_id="starter", period="quarterly").json()
    cancelled = owner_client.post(f"{BILLING}invoices/{second['invoice']['id']}/cancel/")
    assert cancelled.json()["status"] == "void"
    assert cancelled.json()["order"]["status"] == "cancelled"
    with pytest.raises(Exception, match="cancelled"):
        pay(second["invoice"]["id"])


def test_invoice_numbers_run_in_sequence(owner_client: APIClient, org: Organization) -> None:
    start_trial(org)
    numbers = [
        order(owner_client, catalog="vod", plan_id="starter", period="quarterly").json()["invoice"][
            "number"
        ]
        for _ in range(3)
    ]
    seq = [int(n.rsplit("-", 1)[1]) for n in numbers]
    assert seq == [seq[0], seq[0] + 1, seq[0] + 2]


def test_custom_priced_plans_and_unknown_plans_are_refused(
    owner_client: APIClient, org: Organization
) -> None:
    start_trial(org)
    assert order(owner_client, catalog="vod", plan_id="enterprise", period="yearly").json()[
        "code"
    ] == ("contact_sales")
    assert order(owner_client, catalog="vod", plan_id="nope", period="yearly").json()["code"] == (
        "unknown_plan"
    )
    missing = order(owner_client, catalog="vod", period="yearly")
    assert missing.status_code == 400
    assert "plan_id" in missing.json()["details"]


# ----------------------------------------------------------------------------- renewal and change


def test_renewal_extends_from_the_current_end_date(
    owner_client: APIClient, org: Organization
) -> None:
    sub = give_plan(org, "starter")
    old_end = sub.expires_at
    data = order(owner_client, catalog="vod", plan_id="starter", period="quarterly").json()
    assert data["order"]["action"] == "renewal"
    assert len(data["invoice"]["lines"]) == 1
    pay(data["invoice"]["id"])
    sub.refresh_from_db()
    assert sub.pk == current_subscription(org).pk  # type: ignore[union-attr]
    assert abs((sub.expires_at - add_months_dt(old_end, 3)).total_seconds()) < 1
    assert sub.amount_paid == Decimal("144.00")


def test_plan_change_starts_now_with_prorated_credit(
    owner_client: APIClient, org: Organization
) -> None:
    old = give_plan(org, "starter")  # 72 paid for 90 days, 60 days left
    quote = owner_client.post(
        f"{BILLING}quote/",
        {"type": "plan", "catalog": "vod", "plan_id": "growth", "period": "quarterly"},
        format="json",
    ).json()
    assert quote["action"] == "upgrade"
    credit = quote["lines"][1]
    assert credit["kind"] == "credit"
    assert 47 < -credit["amount"] < 49  # about two thirds of 72
    assert quote["total"] == pytest.approx(177 + credit["amount"], abs=0.01)

    data = order(owner_client, catalog="vod", plan_id="growth", period="quarterly").json()
    assert data["order"]["action"] == "upgrade"
    pay(data["invoice"]["id"])
    old.refresh_from_db()
    assert (old.status, old.ended_reason) == ("cancelled", "changed")
    new = current_subscription(org)
    assert new is not None
    assert (new.plan_id, new.storage_gb) == ("growth", 300)
    assert new.starts_at > old.starts_at


def test_live_plans_are_sold_and_unlock_live(owner_client: APIClient, org: Organization) -> None:
    from apps.live import gating

    give_plan(org, "starter")
    assert gating.access(org).allowed is False
    data = order(owner_client, catalog="live", plan_id="live-starter", period="quarterly").json()
    assert data["invoice"]["total"] == 297
    pay(data["invoice"]["id"])
    live = current_subscription(org, Subscription.Kind.LIVE)
    assert live is not None
    assert (live.plan_id, live.seats) == ("live-starter", 2)
    access = gating.access(org)
    assert access.allowed
    assert access.plan_id == "live-starter"
    # The VOD plan is untouched.
    assert current_subscription(org).plan_id == "starter"  # type: ignore[union-attr]


def test_lite_pass_only_without_a_paid_plan(owner_client: APIClient, org: Organization) -> None:
    start_trial(org)
    data = order(owner_client, catalog="vod", plan_id="lite", period="lite").json()
    assert data["invoice"]["total"] == 39
    pay(data["invoice"]["id"])
    sub = current_subscription(org)
    assert sub is not None
    assert sub.plan_id == "lite"
    assert 59 <= (sub.expires_at - sub.starts_at).days <= 60
    again = order(owner_client, catalog="vod", plan_id="lite", period="lite")
    assert again.json()["code"] == "lite_no_renewal"


# ----------------------------------------------------------------------------- top-ups


def test_bandwidth_topup_adds_to_this_month(owner_client: APIClient, org: Organization) -> None:
    sub = give_plan(org, "starter")
    data = owner_client.post(
        f"{BILLING}orders/", {"type": "topup", "pack_id": "bandwidth-500"}, format="json"
    ).json()
    assert data["invoice"]["total"] == 40  # 500 GB at Starter's 0.08
    assert data["order"]["action"] == "topup"
    pay(data["invoice"]["id"])
    topup = TopUp.unscoped.get(order_id=data["order"]["id"])
    from apps.billing import metering

    start, end = metering.month_bounds(sub)
    assert (topup.kind, topup.gb, topup.valid_from, topup.valid_until) == (
        "bandwidth",
        500,
        start,
        end,
    )
    assert metering.bandwidth_limit_gb(sub) == 600
    summary = owner_client.get(f"{BILLING}summary/").json()
    bandwidth = summary["subscriptions"][0]["meters"][0]
    assert bandwidth["key"] == "bandwidth"
    assert bandwidth["topup"] == 500 * 1024**3


def test_storage_topup_raises_the_upload_limit(owner_client: APIClient, org: Organization) -> None:
    from apps.videos.services import remaining_storage

    sub = give_plan(org, "starter")
    before = remaining_storage(org)
    quote = owner_client.post(
        f"{BILLING}quote/", {"type": "topup", "pack_id": "storage-100"}, format="json"
    ).json()
    # 100 GB at 0.05 a month, for the 2 months left on the plan.
    assert quote["lines"][0]["quantity"] == 2
    assert quote["total"] == 10
    data = owner_client.post(
        f"{BILLING}orders/", {"type": "topup", "pack_id": "storage-100"}, format="json"
    ).json()
    pay(data["invoice"]["id"])
    assert remaining_storage(org) == before + 100 * 1024**3
    topup = TopUp.unscoped.get(order_id=data["order"]["id"])
    assert topup.valid_until == sub.expires_at.date() + timedelta(days=1)


def test_topups_need_a_paid_plan(owner_client: APIClient, org: Organization) -> None:
    start_trial(org)
    response = owner_client.post(
        f"{BILLING}orders/", {"type": "topup", "pack_id": "bandwidth-100"}, format="json"
    )
    assert response.status_code == 409
    assert response.json()["code"] == "topup_unavailable"
    packs = owner_client.get(f"{BILLING}catalog/").json()["topups"]["packs"]
    assert all(p["available"] is False and p["price"] is None for p in packs)


# ----------------------------------------------------------------------------- providers


@override_settings(PAYMENT_PROVIDER="fake")
def test_fake_provider_completes_at_once(owner_client: APIClient, org: Organization) -> None:
    start_trial(org)
    data = order(owner_client, catalog="vod", plan_id="scale", period="quarterly").json()
    assert data["checkout"]["status"] == "paid"
    assert data["invoice"]["status"] == "paid"
    assert data["invoice"]["payments"][0]["method"] == "Test card ending 4242"
    assert current_subscription(org).plan_id == "scale"  # type: ignore[union-attr]
    methods = owner_client.get(f"{BILLING}payment-methods/").json()
    assert methods["provider"]["name"] == "fake"
    assert methods["methods"][0]["kind"] == "card"


@override_settings(PAYMENT_PROVIDER="fake")
def test_provider_webhook_marks_invoices_paid(org: Organization, owner: User) -> None:
    start_trial(org)
    quote = services.quote_plan(org, "vod", "starter", "quarterly")
    with override_settings(PAYMENT_PROVIDER="manual"):
        invoice = services.issue(services.build_invoice(org, quote, None, owner), "fake")
    client = APIClient()
    response = client.post(
        "/api/billing/webhook/", {"invoice": invoice.number, "status": "succeeded"}, format="json"
    )
    assert response.status_code == 200, response.json()
    invoice.refresh_from_db()
    assert invoice.status == "paid"
    unknown = client.post("/api/billing/webhook/", {"invoice": "INV-0", "status": "succeeded"})
    assert unknown.status_code == 404


def test_manual_provider_has_no_webhooks() -> None:
    response = APIClient().post("/api/billing/webhook/", {"invoice": "x"}, format="json")
    assert response.status_code == 404
    assert response.json()["code"] == "webhooks_not_supported"


def test_payment_methods_show_bank_details(owner_client: APIClient, org: Organization) -> None:
    start_trial(org)
    data = owner_client.get(f"{BILLING}payment-methods/").json()
    assert data["provider"]["name"] == "manual"
    method = data["methods"][0]
    assert method["kind"] == "bank_transfer"
    assert {"label": "IBAN", "value": "GB00 TEST 0000 0000 0000 00"} in method["details"]


def test_staff_mark_paid_endpoint(owner_client: APIClient, org: Organization, owner: User) -> None:
    start_trial(org)
    invoice_id = order(owner_client, catalog="vod", plan_id="starter", period="quarterly").json()[
        "invoice"
    ]["id"]
    url = f"{BILLING}staff/invoices/{invoice_id}/mark-paid/"
    assert owner_client.post(url, {"reference": "x"}, format="json").status_code == 403
    staff = User.objects.create_user("ops@example.com", "pw", is_staff=True)
    response = client_for(staff).post(url, {"reference": "BANK-42"}, format="json")
    assert response.status_code == 200, response.json()
    assert response.json()["status"] == "paid"
    assert current_subscription(org).plan_id == "starter"  # type: ignore[union-attr]
    transactions = owner_client.get(f"{BILLING}transactions/").json()
    assert transactions[0]["reference"] == "BANK-42"
    assert transactions[0]["invoice_number"] == response.json()["number"]


def test_admin_action_marks_paid(org: Organization, owner: User) -> None:
    from django.contrib.admin.sites import site
    from django.test import RequestFactory

    from apps.billing.admin import InvoiceAdmin

    start_trial(org)
    result = services.create_order(
        org, owner, {"type": "plan", "catalog": "vod", "plan_id": "starter", "period": "yearly"}
    )
    staff = User.objects.create_superuser("root@example.com", "pw")
    request = RequestFactory().post("/admin/")
    request.user = staff
    request._messages = type("M", (), {"add": lambda *a, **k: None})()  # type: ignore[attr-defined]
    InvoiceAdmin(Invoice, site).mark_paid(request, Invoice.unscoped.filter(pk=result.invoice.pk))
    assert Invoice.unscoped.get(pk=result.invoice.pk).status == "paid"
    assert current_subscription(org).plan_id == "starter"  # type: ignore[union-attr]


def test_refund_is_recorded(org: Organization, owner: User) -> None:
    start_trial(org)
    result = services.create_order(
        org, owner, {"type": "plan", "catalog": "vod", "plan_id": "starter", "period": "yearly"}
    )
    invoice = services.mark_paid(result.invoice, provider="manual", reference="B1")
    payment = Payment.unscoped.get(invoice=invoice)
    services.refund(payment)
    payment.refresh_from_db()
    assert payment.status == "refunded"
    assert Payment.unscoped.filter(invoice=invoice, kind="refund").count() == 1


# ----------------------------------------------------------------------------- invoices


def test_invoice_detail_and_printable_html(owner_client: APIClient, org: Organization) -> None:
    start_trial(org)
    data = order(owner_client, catalog="vod", plan_id="growth", period="quarterly").json()
    invoice_id = data["invoice"]["id"]
    listing = owner_client.get(f"{BILLING}invoices/").json()
    assert listing[0]["id"] == invoice_id
    assert listing[0]["description"] == "Growth plan, quarterly"
    detail = owner_client.get(f"{BILLING}invoices/{invoice_id}/").json()
    assert detail["instructions"]
    assert (detail["tax"], detail["tax_rate"]) == (0, 0)
    page = owner_client.get(detail["print_url"])
    assert page.status_code == 200
    assert page["Content-Type"].startswith("text/html")
    html = page.content.decode()
    assert detail["number"] in html
    assert "Growth plan, quarterly" in html
    assert "@media print" in html


@override_settings(BILLING_TAX_RATE="18", BILLING_TAX_LABEL="GST")
def test_tax_rate_setting_applies(owner_client: APIClient, org: Organization) -> None:
    start_trial(org)
    invoice = order(owner_client, catalog="vod", plan_id="starter", period="quarterly").json()[
        "invoice"
    ]
    assert (invoice["subtotal"], invoice["tax"], invoice["total"]) == (72, 12.96, 84.96)
    assert invoice["tax_label"] == "GST"


# ----------------------------------------------------------------------------- access


@pytest.mark.parametrize(
    ("role", "allowed"),
    [(Role.OWNER, True), (Role.ADMIN, True), (Role.BILLING, True), (Role.UPLOADER, False),
     (Role.ANALYST, False)],
)  # fmt: skip
def test_billing_needs_the_billing_permission(
    org: Organization, make_member: Callable[..., User], role: str, allowed: bool
) -> None:
    start_trial(org)
    client = client_for(make_member(org, role))
    for path in ("catalog/", "summary/", "invoices/", "transactions/", "payment-methods/"):
        assert (client.get(f"{BILLING}{path}").status_code == 200) is allowed, path
    created = order(client, catalog="vod", plan_id="starter", period="quarterly")
    assert (created.status_code == 201) is allowed


def test_invoices_are_tenant_scoped(
    owner_client: APIClient,
    org: Organization,
    other_org: Organization,
    make_member: Callable[..., User],
) -> None:
    start_trial(org)
    start_trial(other_org)
    rival = client_for(make_member(other_org, Role.OWNER))
    theirs = order(rival, catalog="vod", plan_id="starter", period="quarterly").json()["invoice"]
    assert owner_client.get(f"{BILLING}invoices/").json() == []
    assert owner_client.get(f"{BILLING}transactions/").json() == []
    for suffix in ("", "print/"):
        assert owner_client.get(f"{BILLING}invoices/{theirs['id']}/{suffix}").status_code == 404
    assert owner_client.post(f"{BILLING}invoices/{theirs['id']}/cancel/").status_code == 404
    assert Invoice.unscoped.get(pk=theirs["id"]).status == "open"
