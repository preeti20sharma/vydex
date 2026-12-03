"""Cross-tenant isolation for TenantModel (exercised through AuditLog, a real tenant model)."""

import pytest

from apps.accounts.models import Organization
from apps.core.models import AuditLog
from apps.core.tenancy import CrossTenantAccessError, get_current_organization, tenant_context

pytestmark = pytest.mark.django_db


def _log(org: Organization, action: str) -> AuditLog:
    with tenant_context(org):
        return AuditLog.objects.create(action=action)


def test_create_assigns_active_org(org: Organization) -> None:
    entry = _log(org, "video.created")
    assert entry.organization_id == org.pk


def test_queries_only_see_active_org(org: Organization, other_org: Organization) -> None:
    mine = _log(org, "mine")
    theirs = _log(other_org, "theirs")

    with tenant_context(org):
        assert list(AuditLog.objects.all()) == [mine]
        assert not AuditLog.objects.filter(pk=theirs.pk).exists()
        with pytest.raises(AuditLog.DoesNotExist):
            AuditLog.objects.get(pk=theirs.pk)


def test_no_active_org_fails_closed(org: Organization) -> None:
    _log(org, "anything")
    assert get_current_organization() is None
    assert AuditLog.objects.count() == 0
    assert AuditLog.unscoped.count() == 1


def test_cannot_write_into_another_tenant(org: Organization, other_org: Organization) -> None:
    theirs = _log(other_org, "theirs")
    with tenant_context(org):
        theirs.action = "tampered"
        with pytest.raises(CrossTenantAccessError):
            theirs.save()
        with pytest.raises(CrossTenantAccessError):
            AuditLog(organization=other_org, action="smuggled").save()
    theirs.refresh_from_db()
    assert theirs.action == "theirs"


def test_bulk_update_cannot_reach_other_tenant(org: Organization, other_org: Organization) -> None:
    theirs = _log(other_org, "theirs")
    with tenant_context(org):
        updated = AuditLog.objects.update(action="mass-edit")
    assert updated == 0
    theirs.refresh_from_db()
    assert theirs.action == "theirs"


def test_context_is_restored(org: Organization, other_org: Organization) -> None:
    with tenant_context(org):
        with tenant_context(other_org):
            assert get_current_organization() == other_org
        assert get_current_organization() == org
    assert get_current_organization() is None
