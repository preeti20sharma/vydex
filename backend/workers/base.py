"""Shared Celery task defaults.

Every pipeline task is idempotent (safe to run twice for the same input), acknowledged late (so a
worker crash re-queues it) and retried with exponential backoff on transient errors.
"""

from __future__ import annotations

from typing import Any

from celery import Task


class TransientError(Exception):
    """Raise for failures worth retrying: network, S3 throttling, a busy GPU."""


class PermanentError(Exception):
    """Raise for failures that retrying cannot fix: corrupt source, unsupported codec."""


class BaseTask(Task):
    acks_late = True
    reject_on_worker_lost = True
    autoretry_for = (TransientError, ConnectionError, TimeoutError)
    retry_backoff = True
    retry_backoff_max = 600
    retry_jitter = True
    max_retries = 5


class PipelineTask(BaseTask):
    """Video pipeline task: ``(video_pk, version, ...)`` arguments. When it fails for good (a
    ``PermanentError``, or retries exhausted) the video is marked ``failed``.

    Failures are caught in ``__call__`` (eager runs never reach ``on_failure``) and again in
    ``on_failure`` (time limits and lost workers never return to ``__call__``); marking is
    idempotent."""

    def __call__(self, *args: Any, **kwargs: Any) -> Any:
        from celery.exceptions import Retry

        try:
            return super().__call__(*args, **kwargs)
        except Retry:
            raise
        except Exception as exc:
            self._mark_failed(args, exc)
            raise

    def on_failure(
        self, exc: Exception, task_id: str, args: tuple, kwargs: dict, einfo: object
    ) -> None:
        self._mark_failed(args, exc)

    @staticmethod
    def _mark_failed(args: tuple, exc: BaseException) -> None:
        from apps.videos.pipeline import mark_failed

        if len(args) >= 2:
            mark_failed(int(args[0]), int(args[1]), exc)
