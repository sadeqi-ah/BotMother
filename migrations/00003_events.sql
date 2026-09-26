-- +goose Up
-- +goose StatementBegin

-- Data plane (brief §5). First data-plane migration. All timestamps UTC.
-- Tenant isolation is via tenant-scoped repo functions; these tables scope by
-- bot_id which is itself resolved from an HMAC-verified X-Bot-Id (invariant I2).

-- Events are range-partitioned by received_at (one partition per month). The
-- unique dedup key CANNOT live here: a partitioned table's unique index must
-- include the partition key, which would let the same idempotency_key exist in
-- two months. Dedup therefore lives in the separate unpartitioned event_keys
-- table (brief §5, read carefully there).
CREATE TABLE events (
    id               uuid NOT NULL DEFAULT gen_random_uuid(),
    bot_id           uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
    type             text NOT NULL,
    idempotency_key  text NOT NULL,
    occurred_at      timestamptz NOT NULL,
    received_at      timestamptz NOT NULL DEFAULT now(),
    telegram_user_id bigint,
    correlation_id   text,
    payload          jsonb,
    time_suspicious  boolean NOT NULL DEFAULT false,
    PRIMARY KEY (id, received_at)
) PARTITION BY RANGE (received_at);

CREATE INDEX events_bot_occurred_idx ON events (bot_id, occurred_at DESC);
CREATE INDEX events_bot_type_occurred_idx ON events (bot_id, type, occurred_at);

-- First-run partitions: the current month and the next month must exist before
-- first ingest (LOCKED gap #14). The daily job keeps creating the next month.
-- Bounds are computed at migration time via date_trunc; partition names follow
-- the events_YYYY_MM convention (LOCKED gap #4).
DO $$
DECLARE
    cur_start date := date_trunc('month', now() AT TIME ZONE 'UTC')::date;
    nxt_start date := (date_trunc('month', now() AT TIME ZONE 'UTC') + interval '1 month')::date;
    nxt_end   date := (date_trunc('month', now() AT TIME ZONE 'UTC') + interval '2 month')::date;
BEGIN
    EXECUTE format(
        'CREATE TABLE IF NOT EXISTS events_%s PARTITION OF events FOR VALUES FROM (%L) TO (%L)',
        to_char(cur_start, 'YYYY_MM'), cur_start, nxt_start);
    EXECUTE format(
        'CREATE TABLE IF NOT EXISTS events_%s PARTITION OF events FOR VALUES FROM (%L) TO (%L)',
        to_char(nxt_start, 'YYYY_MM'), nxt_start, nxt_end);
END $$;

-- Dedup key store: unpartitioned, never purged (brief §5).
CREATE TABLE event_keys (
    bot_id          uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
    idempotency_key text NOT NULL,
    first_seen_at   timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (bot_id, idempotency_key)
);

-- Incremental daily counts per (bot, type).
CREATE TABLE event_rollups_daily (
    bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
    type   text NOT NULL,
    day    date NOT NULL,
    count  bigint NOT NULL DEFAULT 0,
    PRIMARY KEY (bot_id, type, day)
);

-- Latest heartbeat per node. Stale (now()-last_seen_at > 90s) is computed at
-- read time, never stored (brief §5).
CREATE TABLE node_heartbeats (
    bot_id        uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
    node_id       text NOT NULL,
    role          text NOT NULL DEFAULT '',
    region        text NOT NULL DEFAULT '',
    active_jobs   integer NOT NULL DEFAULT 0,
    capacity      integer NOT NULL DEFAULT 0,
    version       text NOT NULL DEFAULT '',
    first_seen_at timestamptz NOT NULL DEFAULT now(),
    last_seen_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (bot_id, node_id)
);
CREATE INDEX node_heartbeats_bot_idx ON node_heartbeats (bot_id, last_seen_at DESC);

-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DROP TABLE IF EXISTS node_heartbeats;
DROP TABLE IF EXISTS event_rollups_daily;
DROP TABLE IF EXISTS event_keys;
DROP TABLE IF EXISTS events;
-- +goose StatementEnd
