"""Signed webhook delivery (Standard Webhooks, HMAC-SHA256) on the ``default`` queue.

One task run is one attempt. Retries are not Celery retries: a failed attempt stores
``next_attempt_at`` (exponential backoff for 24 hours) and ``maintenance.retry_failed_webhooks``
queues it again when due. See ``apps.developers.webhooks``.
"""

from __future__ import annotations

from celery import shared_task

from workers.base import BaseTask


@shared_task(
    base=BaseTask,
    name="workers.webhooks.deliver",
    autoretry_for=(),
    max_retries=0,
    soft_time_limit=45,
    time_limit=60,
)
def deliver(delivery_pk: int) -> str | None:
    from apps.developers.webhooks import attempt

    delivery = attempt(delivery_pk)
    return delivery.status if delivery is not None else None
