"""GDPR: export an organization's data, and delete the organization.

**Export.** An owner or admin asks for an export (Settings, Data). A worker writes a ZIP to the
default storage with one JSON file per kind of record: the organization, its members and
invitations, and every tenant row (videos and their captions and chapters, folders, player
profiles, policies, live streams with chat and polls, analytics findings and blocks, invoices and
tickets with their messages, the audit log, and so on). Secrets never leave: fields that hold a
hash, secret, token, certificate or encrypted value are dropped, and content keys are left out.
Raw playback events are not included (they can be very large); the analytics API and the piracy
CSV export give them per video and per viewer. The requester gets an email, the dashboard lists
the export, and it can be downloaded for ``DataExport.EXPORT_TTL`` (7 days).

**Delete.** An owner deletes the organization by typing its name. At once: the organization is
switched off (members lose access, playback and API keys stop), API keys are revoked and
webhooks disabled. Then ``workers.maintenance.purge_organization`` deletes every stored object
(sources, renditions, packages, posters, live segments, exports), the analytics events in the
event store, and every row of the organization, memberships and invitations included.

Invoices and payments are the exception: tax law requires keeping them (GDPR allows that), and
``Payment`` protects its invoice. When there are any, the organization row stays as an anonymous
tombstone ("Deleted organization", switched off, no members) that holds only them. Otherwise the
organization row is deleted too.
"""

from __future__ import annotations

import io
import json
import zipfile
from datetime import timedelta
from typing import Any

import structlog
from django.apps import apps
from django.core import serializers
from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from django.core.serializers.json import DjangoJSONEncoder
from django.db import transaction
from django.http import HttpRequest
from django.utils import timezone

from apps.core import audit
from apps.core.exceptions import ServiceError
from apps.core.models import TenantModel
from apps.core.tenancy import tenant_context

from .models import DataExport, Invitation, Membership, Organization, User

log = structlog.get_logger(__name__)

# Never exported: rows that are only keys, and the exports themselves.
EXCLUDED_MODELS = {"license.ContentKey", "accounts.DataExport"}
# Kept after an organization is deleted (legal retention of billing records).
RETAINED_MODELS = {"billing.Invoice", "billing.Payment"}
SENSITIVE = ("hash", "secret", "token", "certificate", "encrypted", "password")
EXPORT_COOLDOWN = timedelta(minutes=10)


def _safe(fields: dict[str, Any]) -> dict[str, Any]:
    return {k: v for k, v in fields.items() if not any(word in k.lower() for word in SENSITIVE)}


def _rows(queryset: Any) -> list[dict[str, Any]]:
    return [
        {"id": item["pk"], **_safe(item["fields"])}
        for item in serializers.serialize("python", queryset)
    ]


def tenant_models() -> list[Any]:
    return sorted(
        (
            m
            for m in apps.get_models()
            if issubclass(m, TenantModel) and m._meta.label not in EXCLUDED_MODELS
        ),
        key=lambda m: m._meta.label,
    )


def collect(org: Organization) -> dict[str, list[dict[str, Any]]]:
    """Every exported record of the organization, by file name."""
    from apps.billing.models import InvoiceLine
    from apps.support.models import TicketMessage

    data: dict[str, list[dict[str, Any]]] = {
        "organization": [
            {"id": str(org.pk), "name": org.name, "slug": org.slug, "created_at": org.created_at}
        ],
        "members": [
            {
                "email": m.user.email,
                "name": m.user.full_name,
                "role": m.role,
                "active_from": m.created_at,
            }
            for m in Membership.objects.filter(organization=org).select_related("user")
        ],
        "invitations": [
            {"email": i.email, "role": i.role, "status": i.status, "created_at": i.created_at}
            for i in Invitation.objects.filter(organization=org)
        ],
    }
    for model in tenant_models():
        rows = _rows(model.unscoped.filter(organization=org).order_by("pk"))
        if rows:
            data[model._meta.label_lower.replace(".", "_")] = rows
    data["billing_invoiceline"] = _rows(
        InvoiceLine.objects.filter(invoice__organization=org).order_by("pk")
    )
    data["support_ticketmessage"] = _rows(
        TicketMessage.objects.filter(ticket__organization=org).order_by("pk")
    )
    return {name: rows for name, rows in data.items() if rows}


def build_zip(org: Organization) -> bytes:
    data = collect(org)
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        manifest = {
            "organization": str(org.pk),
            "generated_at": timezone.now(),
            "files": {f"{name}.json": len(rows) for name, rows in data.items()},
            "notes": "Secrets (hashes, tokens, signing secrets, content keys) are never exported. "
            "Raw playback events are not included; use the analytics API for them.",
        }
        archive.writestr("manifest.json", json.dumps(manifest, cls=DjangoJSONEncoder, indent=2))
        for name, rows in data.items():
            archive.writestr(f"{name}.json", json.dumps(rows, cls=DjangoJSONEncoder, indent=2))
    return buffer.getvalue()


# ----------------------------------------------------------------------------- export


def request_export(org: Organization, user: User, request: HttpRequest | None) -> DataExport:
    recent = DataExport.unscoped.filter(
        organization=org, created_at__gte=timezone.now() - EXPORT_COOLDOWN
    ).exclude(status=DataExport.Status.FAILED)
    if recent.exists():
        raise ServiceError(
            "export_recent", "An export was requested a few minutes ago. Use that one.", 409
        )
    with tenant_context(org):
        export = DataExport.objects.create(organization=org, requested_by=user)
        audit.record(organization=org, actor=user, action="org.export_requested", request=request)
    from workers.maintenance import build_data_export

    transaction.on_commit(lambda: build_data_export.delay(export.pk))
    return export


def build_export(export_pk: int) -> DataExport | None:
    export = (
        DataExport.unscoped.select_related("organization", "requested_by")
        .filter(pk=export_pk, status=DataExport.Status.PENDING)
        .first()
    )
    if export is None:
        return None
    org = export.organization
    try:
        content = build_zip(org)
        name = default_storage.save(
            f"orgs/{org.pk}/exports/{org.slug}-{export.pk}.zip", ContentFile(content)
        )
    except Exception as exc:
        log.exception("gdpr.export_failed", export=export.pk)
        export.status = DataExport.Status.FAILED
        export.error = str(exc)[:300]
        export.save(update_fields=["status", "error", "updated_at"])
        return export
    now = timezone.now()
    export.file_name = name
    export.size = len(content)
    export.status = DataExport.Status.READY
    export.completed_at = now
    export.expires_at = now + DataExport.EXPORT_TTL
    export.save(
        update_fields=["file_name", "size", "status", "completed_at", "expires_at", "updated_at"]
    )
    if export.requested_by is not None:
        from django.conf import settings

        from workers.emails import send_templated_email

        send_templated_email(
            "data_export_ready",
            [export.requested_by.email],
            {
                "organization": org.name,
                "url": f"{settings.DASHBOARD_URL.rstrip('/')}/settings",
                "expires_at": export.expires_at.strftime("%d %B %Y, %H:%M UTC"),
            },
        )
    return export


def open_export(export: DataExport) -> Any:
    if export.status != DataExport.Status.READY or not export.file_name:
        raise ServiceError("export_not_ready", "This export is not ready.", 409)
    if export.expires_at and export.expires_at <= timezone.now():
        raise ServiceError("export_expired", "This export has expired. Ask for a new one.", 410)
    return default_storage.open(export.file_name, "rb")


def expire_exports() -> int:
    """Delete export files past their expiry (hourly, with the trash purge)."""
    done = 0
    for export in DataExport.unscoped.filter(
        status=DataExport.Status.READY, expires_at__lte=timezone.now()
    ):
        if export.file_name:
            default_storage.delete(export.file_name)
        export.status = DataExport.Status.EXPIRED
        export.file_name = ""
        export.save(update_fields=["status", "file_name", "updated_at"])
        done += 1
    return done


# ----------------------------------------------------------------------------- delete


def delete_organization(org: Organization, user: User, confirm: str, request: Any) -> None:
    """Switch the organization off now and queue the purge."""
    from apps.developers.models import ApiKey, Webhook

    if confirm.strip() != org.name:
        raise ServiceError("confirmation_mismatch", "Type the organization's name to confirm.", 400)
    now = timezone.now()
    with transaction.atomic():
        Organization.objects.filter(pk=org.pk).update(is_active=False, updated_at=now)
        ApiKey.unscoped.filter(organization=org, revoked_at__isnull=True).update(revoked_at=now)
        Webhook.unscoped.filter(organization=org).update(active=False)
        with tenant_context(org):
            audit.record(
                organization=org, actor=user, action="org.deletion_requested", request=request
            )
    from django.core.cache import cache

    cache.delete(f"plan-ok:{org.pk}")  # playback stops at once, not after the cache minute
    log.info("gdpr.org_deletion_requested", org=str(org.pk), by=str(user.pk))
    from workers.maintenance import purge_organization as task

    transaction.on_commit(lambda: task.delay(str(org.pk)))


def purge_organization(org_id: str) -> bool:
    """Delete every stored object and row of a switched-off organization."""
    from apps.analytics.store import get_store
    from apps.live.models import LiveStream
    from apps.videos import storage
    from apps.videos.models import Video

    org = Organization.objects.filter(pk=org_id, is_active=False).first()
    if org is None:
        return False  # never purge an active organization
    for video in Video.unscoped.filter(organization=org):
        if video.upload_id and video.source_key:
            storage.abort_multipart(video.source_key, video.upload_id)
        for prefix in storage.all_video_prefixes(video):
            storage.delete_prefix(storage.media_bucket(), prefix)
            storage.delete_prefix(storage.source_bucket(), prefix)
    for bucket in (storage.media_bucket(), storage.source_bucket()):
        storage.delete_prefix(bucket, f"orgs/{org.pk}/")
    for stream in LiveStream.unscoped.filter(organization=org):
        storage.delete_prefix(storage.media_bucket(), f"live/{stream.public_id}/")
    for export in DataExport.unscoped.filter(organization=org).exclude(file_name=""):
        default_storage.delete(export.file_name)
    get_store().delete_org(str(org.pk))

    from django.db.models import ProtectedError

    pending = [
        m
        for m in apps.get_models()
        if issubclass(m, TenantModel) and m._meta.label not in RETAINED_MODELS
    ]
    while pending:  # delete in whatever order the PROTECT relations allow
        blocked = []
        for model in pending:
            try:
                model.unscoped.filter(organization=org).delete()
            except ProtectedError:
                blocked.append(model)
        if len(blocked) == len(pending):
            raise RuntimeError(f"Cannot purge {org_id}: {[m.__name__ for m in blocked]}")
        pending = blocked
    Membership.objects.filter(organization=org).delete()
    Invitation.objects.filter(organization=org).delete()

    from apps.billing.models import Invoice

    if Invoice.unscoped.filter(organization=org).exists():
        org.name = "Deleted organization"
        org.slug = f"deleted-{org.pk.hex[:12]}"
        org.save(update_fields=["name", "slug", "updated_at"])
        log.info("gdpr.org_purged", org=org_id, tombstone=True)
    else:
        org.delete()
        log.info("gdpr.org_purged", org=org_id, tombstone=False)
    return True
