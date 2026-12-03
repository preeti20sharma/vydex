"""Shared abstract models and the tenant-scoped manager."""

from __future__ import annotations

from typing import TYPE_CHECKING, Any, TypeVar

from django.conf import settings
from django.db import models

from apps.core.tenancy import CrossTenantAccessError, get_current_organization

if TYPE_CHECKING:
    from apps.accounts.models import Organization

_M = TypeVar("_M", bound=models.Model)


class TimeStampedModel(models.Model):
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        abstract = True


class TenantQuerySet(models.QuerySet[_M]):
    def for_org(self, org: Organization) -> TenantQuerySet[_M]:
        return self.filter(organization=org)


class TenantManager(models.Manager[_M]):
    """Returns only rows of the active organization; nothing when none is active (fail closed)."""

    def get_queryset(self) -> TenantQuerySet[_M]:
        qs: TenantQuerySet[_M] = TenantQuerySet(self.model, using=self._db)
        org = get_current_organization()
        if org is None:
            return qs.none()
        return qs.filter(organization=org)


class TenantModel(TimeStampedModel):
    """Base for every row that belongs to one organization.

    Managers:
      ``objects``  scoped to the active organization. Use this in views and services.
      ``unscoped`` every row. Only for admin, migrations, Celery tasks that set the org explicitly,
                   and cross-tenant jobs such as billing rollups.

    ``unscoped`` is declared first so Django internals (admin, related managers, serializers'
    uniqueness checks) keep their normal behaviour.
    """

    organization = models.ForeignKey(
        "accounts.Organization",
        on_delete=models.CASCADE,
        related_name="+",
        db_index=True,
    )

    unscoped = models.Manager()
    objects = TenantManager()

    class Meta:
        abstract = True

    def save(self, *args: Any, **kwargs: Any) -> None:
        current = get_current_organization()
        if self.organization_id is None and current is not None:
            self.organization = current
        elif current is not None and self.organization_id != current.pk:
            raise CrossTenantAccessError(
                f"{type(self).__name__} belongs to organization {self.organization_id}, "
                f"active organization is {current.pk}"
            )
        super().save(*args, **kwargs)


class AuditLog(TenantModel):
    """Append-only record of security-relevant actions (keys, members, security settings)."""

    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="+",
    )
    action = models.CharField(max_length=64)
    target_type = models.CharField(max_length=64, blank=True)
    target_id = models.CharField(max_length=64, blank=True)
    metadata = models.JSONField(default=dict, blank=True)
    ip_address = models.GenericIPAddressField(null=True, blank=True)

    class Meta:
        ordering = ("-created_at",)
        indexes = [models.Index(fields=["organization", "-created_at"])]

    def __str__(self) -> str:
        return f"{self.action} {self.target_type}:{self.target_id}"
