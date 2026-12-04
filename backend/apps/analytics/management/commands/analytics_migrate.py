"""Apply the ClickHouse schema (``apps.analytics.store.clickhouse_schema``).

Idempotent and versioned: each migration runs once and is recorded in
``<database>.schema_migrations``; running the command again changes nothing. With
``ANALYTICS_STORE=sql`` the event tables are ordinary Django models, so there is nothing to do.

    python manage.py analytics_migrate            # apply what is missing
    python manage.py analytics_migrate --list     # show applied and pending versions
"""

from __future__ import annotations

from typing import Any

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError, CommandParser

from apps.analytics.store.clickhouse import connect, database_name
from apps.analytics.store.clickhouse_schema import BOOKKEEPING, MIGRATIONS


def applied_versions(client: Any, db: str) -> set[int]:
    # ``db`` passed database_name()'s identifier check.
    result = client.query(f"SELECT version FROM {db}.schema_migrations")  # noqa: S608
    return {int(row[0]) for row in result.result_rows}


def migrate(config: dict[str, Any] | None = None, *, stdout: Any = None) -> list[int]:
    """Apply pending migrations; returns the versions applied by this call."""
    config = config or settings.CLICKHOUSE
    db = database_name(config)
    client = connect(config)
    client.command(f"CREATE DATABASE IF NOT EXISTS {db}")
    client.command(BOOKKEEPING.replace("{db}", db))
    done = applied_versions(client, db)
    applied = []
    for migration in MIGRATIONS:
        if migration.version in done:
            continue
        for statement in migration.statements:
            client.command(statement.replace("{db}", db))
        client.insert(
            "schema_migrations",
            [[migration.version, migration.name]],
            column_names=["version", "name"],
            database=db,
        )
        applied.append(migration.version)
        if stdout is not None:
            stdout.write(f"  applied {migration.version:04d}_{migration.name}")
    return applied


class Command(BaseCommand):
    help = "Create or update the ClickHouse analytics tables (idempotent)."

    def add_arguments(self, parser: CommandParser) -> None:
        parser.add_argument("--list", action="store_true", help="Show versions, change nothing.")
        parser.add_argument(
            "--force",
            action="store_true",
            help="Run even when ANALYTICS_STORE is not clickhouse.",
        )

    def handle(self, *args: Any, **options: Any) -> None:
        store = str(getattr(settings, "ANALYTICS_STORE", "sql")).lower()
        if store != "clickhouse" and not options["force"]:
            self.stdout.write(
                f"ANALYTICS_STORE is {store!r}: the event tables are Django models, applied by "
                "`manage.py migrate`. Nothing to do."
            )
            return
        db = database_name()
        try:
            if options["list"]:
                client = connect()
                client.command(f"CREATE DATABASE IF NOT EXISTS {db}")
                client.command(BOOKKEEPING.replace("{db}", db))
                done = applied_versions(client, db)
                for migration in MIGRATIONS:
                    mark = "applied" if migration.version in done else "pending"
                    self.stdout.write(f"  [{mark}] {migration.version:04d}_{migration.name}")
                return
            applied = migrate(stdout=self.stdout)
        except Exception as exc:  # connection refused, auth, SQL errors
            raise CommandError(f"ClickHouse migration failed: {exc}") from exc
        if applied:
            self.stdout.write(self.style.SUCCESS(f"ClickHouse {db}: applied {len(applied)}."))
        else:
            self.stdout.write(f"ClickHouse {db}: up to date.")
