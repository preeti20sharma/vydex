"""Periodic maintenance tasks scheduled by Celery Beat (see config/celery.py).

Plan expiry and reminders (phases 3 and 9), trash purge (phase 4), webhook retries (phase 6) and
the hourly usage rollup with its 80 %/100 % warnings (phase 9).
"""

from __future__ import annotations

import structlog
from celery import shared_task

from workers.base import BaseTask

log = structlog.get_logger(__name__)


@shared_task(base=BaseTask, name="workers.maintenance.ping")
def ping() -> str:
    """Round-trip check used by /readyz?deep=1 and by tests."""
    return "pong"


@shared_task(base=BaseTask, name="workers.maintenance.purge_trash")
def purge_trash() -> int:
    """Hourly: delete videos trashed more than 7 days ago, uploads abandoned for 2 days, and data
    export files past their expiry."""
    from apps.accounts.gdpr import expire_exports
    from apps.videos.services import purge_expired

    purged = purge_expired()
    exports = expire_exports()
    log.info("maintenance.purge_trash", purged=purged, exports=exports)
    return purged


@shared_task(base=BaseTask, name="workers.maintenance.rollup_usage")
def rollup_usage() -> int:
    """Hourly: meter each organization's bandwidth and storage into ``UsageDaily`` (yesterday's
    final numbers and today's so far) and send 80 %/100 % usage warnings, once each."""
    from apps.billing.metering import rollup

    orgs = rollup()
    log.info("maintenance.rollup_usage", orgs=orgs)
    return orgs


@shared_task(
    base=BaseTask, name="workers.maintenance.flush_api_usage", soft_time_limit=50, time_limit=60
)
def flush_api_usage() -> int:
    """Every API_USAGE_FLUSH_SECONDS: write the buffered public API usage counters."""
    from apps.developers.usage import flush

    return flush()


@shared_task(base=BaseTask, name="workers.maintenance.expire_plans")
def expire_plans() -> int:
    """Daily: trials and plans past their end date become ``expired`` (playback and live stop),
    and owners and billing members are reminded 7 days and 1 day before a plan ends."""
    from apps.billing.metering import expiry_reminders
    from apps.billing.services import expire_lapsed

    expired = expire_lapsed()
    reminded = expiry_reminders()
    log.info("maintenance.expire_plans", expired=expired, reminded=reminded)
    return expired


@shared_task(base=BaseTask, name="workers.maintenance.retry_failed_webhooks")
def retry_failed_webhooks() -> int:
    """Every minute: queue webhook deliveries whose next retry is due."""
    from apps.developers.webhooks import queue_due

    retried = queue_due()
    if retried:
        log.info("maintenance.retry_failed_webhooks", retried=retried)
    return retried


@shared_task(base=BaseTask, name="workers.maintenance.build_data_export", acks_late=True)
def build_data_export(export_pk: int) -> str | None:
    """Build a GDPR data export (Settings, Organization) and email the requester."""
    from apps.accounts.gdpr import build_export

    export = build_export(export_pk)
    return export.status if export else None


@shared_task(base=BaseTask, name="workers.maintenance.purge_organization", acks_late=True)
def purge_organization(org_id: str) -> bool:
    """Delete a switched-off organization's stored objects, events and rows (GDPR delete)."""
    from apps.accounts.gdpr import purge_organization as purge

    done = purge(org_id)
    log.info("maintenance.purge_organization", org=org_id, done=done)
    return done
