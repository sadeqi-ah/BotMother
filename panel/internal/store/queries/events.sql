-- Data-plane queries (brief §5/§7). Ingest is machine-to-machine: GetBotByID is
-- NOT tenant-scoped (bot_id comes from an HMAC-verified X-Bot-Id, invariant I2).
-- All panel-facing reads below ARE tenant-scoped.

-- name: GetBotByID :one
SELECT * FROM bots
WHERE id = $1;

-- name: InsertEventKey :execrows
INSERT INTO event_keys (bot_id, idempotency_key)
VALUES ($1, $2)
ON CONFLICT (bot_id, idempotency_key) DO NOTHING;

-- name: InsertEvent :exec
INSERT INTO events (
    bot_id, type, idempotency_key, occurred_at,
    telegram_user_id, correlation_id, payload, time_suspicious
) VALUES ($1, $2, $3, $4, $5, $6, $7, $8);

-- name: UpsertRollup :exec
INSERT INTO event_rollups_daily (bot_id, type, day, count)
VALUES ($1, $2, $3, 1)
ON CONFLICT (bot_id, type, day)
DO UPDATE SET count = event_rollups_daily.count + 1;

-- name: TouchBotLastSeen :exec
UPDATE bots SET last_seen_at = now() WHERE id = $1;

-- name: UpsertHeartbeat :exec
INSERT INTO node_heartbeats (
    bot_id, node_id, role, region, active_jobs, capacity, version, last_seen_at
) VALUES ($1, $2, $3, $4, $5, $6, $7, now())
ON CONFLICT (bot_id, node_id) DO UPDATE SET
    role        = EXCLUDED.role,
    region      = EXCLUDED.region,
    active_jobs = EXCLUDED.active_jobs,
    capacity    = EXCLUDED.capacity,
    version     = EXCLUDED.version,
    last_seen_at = now();

-- name: RetireNode :exec
-- The bot says the node is gone on purpose, so it must not go stale and alert.
DELETE FROM node_heartbeats WHERE bot_id = $1 AND node_id = $2;

-- name: ListEvents :many
-- Cursor over (occurred_at desc, id desc); NULL cursor = first page. type='' = all.
SELECT id, bot_id, type, idempotency_key, occurred_at, received_at,
       telegram_user_id, correlation_id, payload, time_suspicious
FROM events
WHERE bot_id = $1
  AND (sqlc.narg('type')::text IS NULL OR type = sqlc.narg('type'))
  AND (
        sqlc.narg('before_ts')::timestamptz IS NULL
        OR occurred_at < sqlc.narg('before_ts')
        OR (occurred_at = sqlc.narg('before_ts') AND id < sqlc.narg('before_id'))
      )
ORDER BY occurred_at DESC, id DESC
LIMIT $2;

-- name: ListRollups :many
SELECT type, day, count
FROM event_rollups_daily
WHERE bot_id = $1 AND day >= $2
ORDER BY day DESC, type;

-- name: ListBotsForFleet :many
SELECT id, name, status, base_url, last_seen_at
FROM bots
WHERE tenant_id = $1
ORDER BY created_at DESC;

-- name: ListHeartbeatsForTenant :many
SELECT h.bot_id, h.node_id, h.role, h.region, h.active_jobs, h.capacity,
       h.version, h.first_seen_at, h.last_seen_at,
       (now() - h.last_seen_at > interval '90 seconds') AS stale
FROM node_heartbeats h
JOIN bots b ON b.id = h.bot_id
WHERE b.tenant_id = $1
ORDER BY h.bot_id, h.node_id;

-- name: ListStaleNodesAll :many
-- Nodes not seen for >5 minutes, across every tenant (health poller alert
-- source; brief §14 node-stale threshold). Only active bots are considered so
-- paused/archived bots don't raise alerts.
SELECT h.bot_id, b.name AS bot_name, h.node_id, h.last_seen_at
FROM node_heartbeats h
JOIN bots b ON b.id = h.bot_id
WHERE b.status = 'active'
  AND now() - h.last_seen_at > interval '5 minutes'
ORDER BY h.bot_id, h.node_id;
