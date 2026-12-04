-- The analytics database. Its tables (playback_events, security_events and the rollups fed by
-- materialized views) are versioned migrations in backend/apps/analytics/store/clickhouse_schema.py,
-- applied by `python manage.py analytics_migrate` (the web container runs it on start).

CREATE DATABASE IF NOT EXISTS vaultstream;
