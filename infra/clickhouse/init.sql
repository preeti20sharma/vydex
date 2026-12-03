-- Analytics store. Django never writes these through the ORM: the ingest endpoint batches inserts
-- with clickhouse-connect, and dashboards read the materialized rollups below.

CREATE DATABASE IF NOT EXISTS vaultstream;

-- Raw player events: start, heartbeat (every 10 s), pause, seek_from, seek_to, quality, ended, error, exit
CREATE TABLE IF NOT EXISTS vaultstream.playback_events
(
    org_id      UUID,
    video_id    String,
    session_id  String,
    user_id     String,
    ip          String,
    country     LowCardinality(String),
    device      LowCardinality(String),
    browser     LowCardinality(String),
    event       LowCardinality(String),
    position    Float32,
    rendition   LowCardinality(String),
    buffer_ms   UInt32 DEFAULT 0,
    watched_ms  UInt32 DEFAULT 0,
    ts          DateTime64(3, 'UTC')
)
ENGINE = MergeTree
PARTITION BY toYYYYMM(ts)
ORDER BY (org_id, video_id, ts)
TTL toDateTime(ts) + INTERVAL 13 MONTH;

-- Security signals scored by the piracy rules (phase 7)
CREATE TABLE IF NOT EXISTS vaultstream.security_events
(
    org_id              UUID,
    user_id             String,
    session_id          String,
    video_id            String,
    ip                  String,
    country             LowCardinality(String),
    device_fingerprint  String,
    user_agent          String,
    reason              LowCardinality(String),
    severity            UInt16,
    ts                  DateTime64(3, 'UTC')
)
ENGINE = MergeTree
PARTITION BY toYYYYMM(ts)
ORDER BY (org_id, user_id, ts)
TTL toDateTime(ts) + INTERVAL 25 MONTH;

-- Daily per-video views, unique viewers, watch time, completions
CREATE TABLE IF NOT EXISTS vaultstream.video_daily
(
    org_id       UUID,
    video_id     String,
    day          Date,
    sessions     AggregateFunction(uniq, String),
    viewers      AggregateFunction(uniq, String),
    watch_ms     AggregateFunction(sum, UInt64),
    completions  AggregateFunction(sum, UInt64)
)
ENGINE = AggregatingMergeTree
ORDER BY (org_id, video_id, day);

CREATE MATERIALIZED VIEW IF NOT EXISTS vaultstream.video_daily_mv TO vaultstream.video_daily AS
SELECT
    org_id,
    video_id,
    toDate(ts)                              AS day,
    uniqState(session_id)                   AS sessions,
    uniqState(user_id)                      AS viewers,
    sumState(toUInt64(watched_ms))          AS watch_ms,
    sumState(toUInt64(event = 'ended'))     AS completions
FROM vaultstream.playback_events
GROUP BY org_id, video_id, day;

-- Per-user watch time per video per day (watch-time rules, per-user analytics)
CREATE TABLE IF NOT EXISTS vaultstream.user_watch_daily
(
    org_id    UUID,
    user_id   String,
    video_id  String,
    day       Date,
    watch_ms  UInt64
)
ENGINE = SummingMergeTree
ORDER BY (org_id, user_id, video_id, day);

CREATE MATERIALIZED VIEW IF NOT EXISTS vaultstream.user_watch_daily_mv TO vaultstream.user_watch_daily AS
SELECT org_id, user_id, video_id, toDate(ts) AS day, sum(toUInt64(watched_ms)) AS watch_ms
FROM vaultstream.playback_events
WHERE user_id != ''
GROUP BY org_id, user_id, video_id, day;

-- Engagement heatmap in 5-second buckets: watched, skipped away from, dropped at
CREATE TABLE IF NOT EXISTS vaultstream.video_heatmap
(
    org_id    UUID,
    video_id  String,
    bucket    UInt32,
    watched   UInt64,
    skipped   UInt64,
    dropped   UInt64
)
ENGINE = SummingMergeTree
ORDER BY (org_id, video_id, bucket);

CREATE MATERIALIZED VIEW IF NOT EXISTS vaultstream.video_heatmap_mv TO vaultstream.video_heatmap AS
SELECT
    org_id,
    video_id,
    toUInt32(intDiv(toUInt32(position), 5) * 5)  AS bucket,
    countIf(event = 'heartbeat')                 AS watched,
    countIf(event = 'seek_from')                 AS skipped,
    countIf(event = 'exit')                      AS dropped
FROM vaultstream.playback_events
GROUP BY org_id, video_id, bucket;
