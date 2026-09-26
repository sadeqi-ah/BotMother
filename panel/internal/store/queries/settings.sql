-- name: GetBotSettings :one
SELECT bot_id, values, config_version, updated_at
FROM bot_settings
WHERE bot_id = $1;

-- name: UpsertBotSettings :one
-- Inserts the first settings row (version 1) or overwrites values and bumps the
-- version on every subsequent write. Returns the stored row so the caller learns
-- the new config_version without a second read.
INSERT INTO bot_settings (bot_id, values, config_version, updated_at)
VALUES ($1, $2, 1, now())
ON CONFLICT (bot_id) DO UPDATE
SET values = EXCLUDED.values,
    config_version = bot_settings.config_version + 1,
    updated_at = now()
RETURNING bot_id, values, config_version, updated_at;
