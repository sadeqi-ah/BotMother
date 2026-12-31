-- name: CreateBot :one
INSERT INTO bots (
    tenant_id, name, base_url, schema_source,
    hmac_secret_enc, enc_key_id, icon
) VALUES ($1, $2, $3, $4, $5, $6, $7)
RETURNING *;

-- name: GetBot :one
SELECT * FROM bots
WHERE id = $1 AND tenant_id = $2;

-- name: ListBots :many
SELECT id, name, status, base_url, icon, created_at
FROM bots
WHERE tenant_id = $1
ORDER BY created_at DESC;

-- name: ListActiveBotsAll :many
-- All active bots across every tenant (the health poller runs tenant-agnostic;
-- it needs the full row to decrypt the secret and sign the /health probe).
SELECT * FROM bots
WHERE status = 'active'
ORDER BY id;

-- name: UpdateBotStatus :one
UPDATE bots
SET status = $3,
    archived_at = CASE WHEN $3 = 'archived' THEN now() ELSE archived_at END,
    updated_at = now()
WHERE id = $1 AND tenant_id = $2
RETURNING *;

-- name: DeleteBot :exec
DELETE FROM bots
WHERE id = $1 AND tenant_id = $2;

-- name: UpdateBotProfile :one
UPDATE bots
SET name = $3,
    icon = $4,
    updated_at = now()
WHERE id = $1 AND tenant_id = $2
RETURNING *;

-- name: UpdateBotBaseURL :one
UPDATE bots
SET base_url = $3,
    updated_at = now()
WHERE id = $1 AND tenant_id = $2
RETURNING *;

-- name: RotateBotSecret :exec
UPDATE bots
SET hmac_secret_prev_enc = hmac_secret_enc,
    hmac_secret_enc = $3,
    enc_key_id = $4,
    secret_rotated_at = now(),
    updated_at = now()
WHERE id = $1 AND tenant_id = $2;

-- name: InsertSchema :one
INSERT INTO bot_schemas (
    bot_id, schema_version, schema_hash, document, source, validation_errors
) VALUES ($1, $2, $3, $4, $5, $6)
RETURNING *;

-- name: ListSchemas :many
SELECT id, bot_id, schema_version, schema_hash, source, is_active,
       dry_run_ok, dry_run_at, validation_errors, fetched_at
FROM bot_schemas
WHERE bot_id = $1
ORDER BY fetched_at DESC;

-- name: GetSchema :one
SELECT * FROM bot_schemas
WHERE id = $1 AND bot_id = $2;

-- name: GetActiveSchema :one
SELECT * FROM bot_schemas
WHERE bot_id = $1 AND is_active;

-- name: MarkDryRunOK :exec
UPDATE bot_schemas
SET dry_run_ok = true, dry_run_at = now()
WHERE id = $1 AND bot_id = $2;

-- name: DeactivateSchemas :exec
UPDATE bot_schemas SET is_active = false
WHERE bot_id = $1 AND is_active;

-- name: DeleteStagedSchemas :exec
DELETE FROM bot_schemas
WHERE bot_id = $1 AND NOT is_active;

-- name: ActivateSchema :exec
UPDATE bot_schemas SET is_active = true
WHERE id = $1 AND bot_id = $2;
