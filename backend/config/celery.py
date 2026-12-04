"""Celery application: queues, routing and the periodic schedule.

Queues
  media      FFmpeg probe/transcode/thumbnails (CPU or GPU heavy, concurrency 1-2 per box)
  packaging  Shaka Packager + encryption
  captions   faster-whisper transcription
  default    emails, webhooks, analytics flushes and piracy rules, maintenance, live health

Run a worker per queue group, e.g.
  celery -A config worker -Q media,packaging -c 2
  celery -A config worker -Q default,captions -c 8
  celery -A config beat
"""

from __future__ import annotations

import os

from celery import Celery
from celery.schedules import crontab
from kombu import Exchange, Queue

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings.dev")

app = Celery("vaultstream")
app.config_from_object("django.conf:settings", namespace="CELERY")

QUEUE_NAMES = ("media", "packaging", "captions", "default")

app.conf.task_queues = tuple(Queue(name, Exchange(name), routing_key=name) for name in QUEUE_NAMES)
app.conf.task_routes = {
    # Exact names win over the patterns below.
    "workers.live.record_session": {"queue": "media"},
    "workers.media.*": {"queue": "media"},
    "workers.packaging.*": {"queue": "packaging"},
    "workers.captions.*": {"queue": "captions"},
    "workers.webhooks.*": {"queue": "default"},
    "workers.emails.*": {"queue": "default"},
    "workers.maintenance.*": {"queue": "default"},
    "workers.analytics.*": {"queue": "default"},
    "workers.live.*": {"queue": "default"},
}

app.conf.beat_schedule = {
    "purge-trash": {
        "task": "workers.maintenance.purge_trash",
        "schedule": crontab(minute=15, hour="*/1"),
    },
    "rollup-usage": {
        "task": "workers.maintenance.rollup_usage",
        "schedule": crontab(minute=5),
    },
    "expire-plans": {
        "task": "workers.maintenance.expire_plans",
        "schedule": crontab(minute=0, hour=0),
    },
    "retry-webhooks": {
        "task": "workers.maintenance.retry_failed_webhooks",
        "schedule": 60.0,
    },
    "flush-analytics": {
        "task": "workers.analytics.flush_events",
        "schedule": float(os.environ.get("ANALYTICS_FLUSH_SECONDS", "5")),
        "options": {"expires": 30},
    },
    "piracy-rules": {
        "task": "workers.analytics.run_piracy_rules",
        "schedule": crontab(minute=f"*/{int(os.environ.get('PIRACY_RULES_MINUTES', '5'))}"),
    },
    "live-health": {
        "task": "workers.live.poll_health",
        "schedule": float(os.environ.get("LIVE_HEALTH_SECONDS", "10")),
        "options": {"expires": 20},
    },
    "live-cleanup": {
        "task": "workers.live.cleanup_sessions",
        "schedule": crontab(minute=40),
    },
    "flush-api-usage": {
        "task": "workers.maintenance.flush_api_usage",
        "schedule": float(os.environ.get("API_USAGE_FLUSH_SECONDS", "30")),
        "options": {"expires": 60},
    },
    "expire-original-downloads": {
        "task": "workers.analytics.expire_original_downloads",
        "schedule": crontab(minute=20),
    },
}

app.conf.imports = (
    "workers.media",
    "workers.packaging",
    "workers.captions",
    "workers.webhooks",
    "workers.emails",
    "workers.maintenance",
    "workers.analytics",
    "workers.live",
)
