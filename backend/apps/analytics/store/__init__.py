"""Event stores. ``ANALYTICS_STORE`` picks one: ``clickhouse`` (Docker, production) or ``sql``
(local development and tests). Use ``get_store()``; never import a store class directly in
request code."""

from __future__ import annotations

from functools import lru_cache

from django.conf import settings

from .base import EventStore, Filters, PlaybackRow, SecurityRow

__all__ = ["EventStore", "Filters", "PlaybackRow", "SecurityRow", "get_store"]


@lru_cache(maxsize=4)
def _build(name: str) -> EventStore:
    if name == "clickhouse":
        from .clickhouse import ClickHouseStore

        return ClickHouseStore()
    if name == "sql":
        from .sql import SqlStore

        return SqlStore()
    raise ValueError(f"ANALYTICS_STORE must be 'clickhouse' or 'sql', not {name!r}")


def get_store() -> EventStore:
    return _build(str(getattr(settings, "ANALYTICS_STORE", "sql")).lower())
