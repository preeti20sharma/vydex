"""ClickHouse schema, as numbered migrations applied by ``manage.py analytics_migrate``.

Each migration is a list of statements. Statements must be idempotent (``IF NOT EXISTS``) so a run
that stopped half way can simply be repeated; ``{db}`` is replaced by the configured database.
Applied versions are recorded in ``{db}.schema_migrations``. Never edit a released migration:
add a new one.

Tables:
  playback_events   raw player and server events, kept 37 months (TTL)
  security_events   refusals and suspicious signals, kept 37 months
  video_daily       per org, day and video: views, completions, watch time, bytes, unique viewers
  user_watch_daily  per org, userId, video and day: views, watch time, last seen
  video_heatmap     per org, video, day and 5-second bucket: heartbeats played there
The three rollups are filled by materialized views on ``playback_events``.
"""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class Migration:
    version: int
    name: str
    statements: tuple[str, ...]


BOOKKEEPING = """
CREATE TABLE IF NOT EXISTS {db}.schema_migrations
(
    version     UInt32,
    name        String,
    applied_at  DateTime('UTC') DEFAULT now()
)
ENGINE = MergeTree
ORDER BY version
"""

_0001 = (
    """
    CREATE TABLE IF NOT EXISTS {db}.playback_events
    (
        org_id              UUID,
        video_id            String,
        session_id          String,
        user_id             String,
        viewer              String,
        ip                  String,
        country             LowCardinality(String),
        device              LowCardinality(String),
        browser             LowCardinality(String),
        os                  LowCardinality(String),
        device_fingerprint  String,
        referrer_domain     LowCardinality(String),
        event               LowCardinality(String),
        position            Float32,
        watched_ms          UInt32,
        rendition_height    UInt16,
        bitrate             UInt64,
        buffer_ms           UInt32,
        dropped_frames      UInt32,
        error_code          LowCardinality(String),
        bytes_estimate      UInt64,
        ts                  DateTime64(3, 'UTC')
    )
    ENGINE = MergeTree
    PARTITION BY toYYYYMM(ts)
    ORDER BY (org_id, toDate(ts), video_id, session_id, ts)
    TTL toDateTime(ts) + INTERVAL 37 MONTH
    """,
    """
    CREATE TABLE IF NOT EXISTS {db}.security_events
    (
        org_id              UUID,
        user_id             String,
        viewer              String,
        session_id          String,
        video_id            String,
        ip                  String,
        country             LowCardinality(String),
        device_fingerprint  String,
        user_agent          String,
        reason              LowCardinality(String),
        detail              String,
        blocked             UInt8,
        severity            UInt16,
        ts                  DateTime64(3, 'UTC')
    )
    ENGINE = MergeTree
    PARTITION BY toYYYYMM(ts)
    ORDER BY (org_id, toDate(ts), viewer, ts)
    TTL toDateTime(ts) + INTERVAL 37 MONTH
    """,
    """
    CREATE TABLE IF NOT EXISTS {db}.video_daily
    (
        org_id       UUID,
        video_id     String,
        day          Date,
        views        SimpleAggregateFunction(sum, UInt64),
        completions  SimpleAggregateFunction(sum, UInt64),
        watch_ms     SimpleAggregateFunction(sum, UInt64),
        bytes        SimpleAggregateFunction(sum, UInt64),
        viewers      AggregateFunction(uniq, String)
    )
    ENGINE = AggregatingMergeTree
    PARTITION BY toYYYYMM(day)
    ORDER BY (org_id, day, video_id)
    """,
    """
    CREATE MATERIALIZED VIEW IF NOT EXISTS {db}.video_daily_mv TO {db}.video_daily AS
    SELECT
        org_id,
        video_id,
        toDate(ts)                              AS day,
        toUInt64(countIf(event = 'start'))      AS views,
        toUInt64(countIf(event = 'ended'))      AS completions,
        toUInt64(sum(watched_ms))               AS watch_ms,
        toUInt64(sum(bytes_estimate))           AS bytes,
        uniqState(viewer)                       AS viewers
    FROM {db}.playback_events
    GROUP BY org_id, video_id, day
    """,
    """
    CREATE TABLE IF NOT EXISTS {db}.user_watch_daily
    (
        org_id     UUID,
        user_id    String,
        video_id   String,
        day        Date,
        views      SimpleAggregateFunction(sum, UInt64),
        watch_ms   SimpleAggregateFunction(sum, UInt64),
        last_seen  SimpleAggregateFunction(max, DateTime64(3, 'UTC'))
    )
    ENGINE = AggregatingMergeTree
    PARTITION BY toYYYYMM(day)
    ORDER BY (org_id, user_id, video_id, day)
    """,
    """
    CREATE MATERIALIZED VIEW IF NOT EXISTS {db}.user_watch_daily_mv TO {db}.user_watch_daily AS
    SELECT
        org_id,
        user_id,
        video_id,
        toDate(ts)                          AS day,
        toUInt64(countIf(event = 'start'))  AS views,
        toUInt64(sum(watched_ms))           AS watch_ms,
        max(ts)                             AS last_seen
    FROM {db}.playback_events
    WHERE user_id != ''
    GROUP BY org_id, user_id, video_id, day
    """,
    """
    CREATE TABLE IF NOT EXISTS {db}.video_heatmap
    (
        org_id    UUID,
        video_id  String,
        day       Date,
        bucket    UInt32,
        views     UInt64
    )
    ENGINE = SummingMergeTree
    PARTITION BY toYYYYMM(day)
    ORDER BY (org_id, video_id, day, bucket)
    """,
    """
    CREATE MATERIALIZED VIEW IF NOT EXISTS {db}.video_heatmap_mv TO {db}.video_heatmap AS
    SELECT
        org_id,
        video_id,
        toDate(ts)                                                AS day,
        toUInt32(intDiv(toUInt32(greatest(position, 0)), 5) * 5)  AS bucket,
        toUInt64(count())                                         AS views
    FROM {db}.playback_events
    WHERE event = 'heartbeat'
    GROUP BY org_id, video_id, day, bucket
    """,
)

MIGRATIONS: tuple[Migration, ...] = (
    Migration(1, "events_and_rollups", tuple(s.strip() for s in _0001)),
)

# Tables a test run truncates between tests, and a GDPR delete clears for one organization.
TABLES = (
    "playback_events",
    "security_events",
    "video_daily",
    "user_watch_daily",
    "video_heatmap",
)
