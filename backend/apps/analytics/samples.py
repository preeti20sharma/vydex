"""Made-up data for plan-gated tabs: the same shape as the real payload, so the dashboard can show
a blurred preview behind the upgrade prompt. Deterministic, and never anyone's real viewers."""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from typing import Any

from django.utils import timezone

from .models import Priority


def _days(n: int = 30) -> list[date]:
    today = timezone.now().date()
    return [today - timedelta(days=n - 1 - i) for i in range(n)]


def _range() -> dict[str, Any]:
    days = _days()
    return {"start": days[0], "end": days[-1], "clamped": False}


def _at(days_ago: int, hour: int = 12) -> datetime:
    day = timezone.now().date() - timedelta(days=days_ago)
    return datetime(day.year, day.month, day.day, hour, tzinfo=UTC)


def watch_time() -> dict[str, Any]:
    names = ["learner-1042", "learner-0877", "learner-1310", "learner-0451", "learner-0999"]
    return {
        "range": _range(),
        "rows": [
            {
                "user_id": name,
                "views": 42 - 7 * i,
                "videos": 12 - 2 * i,
                "watch_seconds": 51_000 - 8_300 * i,
                "last_seen": _at(i),
            }
            for i, name in enumerate(names)
        ],
    }


def blocked() -> dict[str, Any]:
    reasons = [
        ("domain_not_allowed", "Site not on the video's whitelist", 64),
        ("otp_reused", "OTP reused", 31),
        ("country_not_allowed", "Country not allowed", 18),
        ("blocked", "Blocked viewer", 9),
    ]
    return {
        "range": _range(),
        "total": sum(c for _, _, c in reasons),
        "reasons": [{"reason": r, "label": label, "count": c} for r, label, c in reasons],
        "series": [{"date": d, "count": (i * 7) % 9} for i, d in enumerate(_days())],
    }


def piracy_summary() -> dict[str, Any]:
    return {
        "range": _range(),
        "total_attempts": 148,
        "blocked_sessions": 122,
        "confirmed_piracy": 3,
        "flagged_viewers": 17,
        "active_blocks": 4,
        "by_priority": {"none": 0, "low": 9, "medium": 5, "high": 3},
        "by_rule": {"bad_origin": 61, "otp_reuse": 30, "many_ips": 22, "headless": 9},
    }


def piracy_viewers() -> list[dict[str, Any]]:
    rows = [
        ("learner-2201", "198.51.100.23", 24, "many_countries", 165, Priority.HIGH, True),
        ("learner-1187", "203.0.113.41", 11, "otp_reuse", 85, Priority.HIGH, False),
        ("learner-0932", "192.0.2.77", 6, "headless", 55, Priority.MEDIUM, False),
        ("", "198.51.100.200", 4, "bad_origin", 20, Priority.LOW, False),
    ]
    labels = {
        "many_countries": "Many countries",
        "otp_reuse": "OTP reused",
        "headless": "Headless browser",
        "bad_origin": "Non-whitelisted site",
    }
    return [
        {
            "viewer": user_id or f"ip:{ip}",
            "user_id": user_id,
            "ip": ip,
            "blocked_sessions": blocked_sessions,
            "findings": blocked_sessions + 2,
            "top_reason": reason,
            "top_reason_label": labels[reason],
            "reasons": {reason: blocked_sessions},
            "score": score,
            "priority": priority,
            "countries": ["US", "DE"] if i == 0 else ["US"],
            "ip_count": 7 if i == 0 else 1,
            "last_seen": _at(i, 9),
            "blocked": blocked,
            "warned": False,
        }
        for i, (user_id, ip, blocked_sessions, reason, score, priority, blocked) in enumerate(rows)
    ]


def watch_rules() -> list[dict[str, Any]]:
    now = timezone.now()
    return [
        {
            "id": 0,
            "name": "Full course: 40 hours",
            "folder": {"id": 0, "name": "Course", "path": ["Course"]},
            "allowed_seconds": 40 * 3600,
            "window_days": 180,
            "auto_block": False,
            "enabled": True,
            "flagged_viewers": 3,
            "created_at": now,
            "updated_at": now,
        }
    ]
