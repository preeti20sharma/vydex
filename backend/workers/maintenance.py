"""Periodic maintenance tasks scheduled by Celery Beat (see config/celery.py).

Plan expiry (phase 3) and trash purge (phase 4) are live. The others are filled in by the phase that
owns their data: webhook retries (6), usage rollup (9). Until then each is a logged no-op so Beat
runs cleanly.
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
    """Hourly: delete videos trashed more than 7 days ago, and uploads abandoned for 2 days."""
    from apps.videos.services import purge_expired

    purged = purge_expired()
    log.info("maintenance.purge_trash", purged=purged)
    return purged


@shared_task(base=BaseTask, name="workers.maintenance.rollup_usage")
def rollup_usage() -> int:
    log.info("maintenance.rollup_usage", orgs=0)
    return 0


@shared_task(base=BaseTask, name="workers.maintenance.expire_plans")
def expire_plans() -> int:
    """Daily: trials and plans past their end date become ``expired``."""
    from apps.billing.services import expire_lapsed

    expired = expire_lapsed()
    log.info("maintenance.expire_plans", expired=expired)
    return expired


@shared_task(base=BaseTask, name="workers.maintenance.retry_failed_webhooks")
def retry_failed_webhooks() -> int:
    log.info("maintenance.retry_failed_webhooks", retried=0)
    return 0
