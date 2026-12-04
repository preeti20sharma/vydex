"""Analytics tasks on the ``default`` queue, scheduled by Celery Beat (see config/celery.py).

flush_events               every ANALYTICS_FLUSH_SECONDS: buffered events into the event store
run_piracy_rules           every PIRACY_RULES_MINUTES: the periodic piracy rules
expire_original_downloads  hourly: switch off original-file downloads after 24 hours
"""

from __future__ import annotations

from celery import shared_task

from workers.base import BaseTask


@shared_task(
    base=BaseTask, name="workers.analytics.flush_events", soft_time_limit=50, time_limit=60
)
def flush_events() -> int:
    from django.core.cache import cache

    from apps.analytics.ingest import FLUSH_QUEUED_KEY, flush

    cache.delete(FLUSH_QUEUED_KEY)
    return flush()


@shared_task(
    base=BaseTask, name="workers.analytics.run_piracy_rules", soft_time_limit=240, time_limit=280
)
def run_piracy_rules() -> int:
    from apps.analytics.piracy import run_rules

    return run_rules()


@shared_task(base=BaseTask, name="workers.analytics.expire_original_downloads")
def expire_original_downloads() -> int:
    from apps.analytics.security import expire_original_downloads as expire

    return expire()
