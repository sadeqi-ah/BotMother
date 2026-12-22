-- name: ListSavedAudiences :many
SELECT * FROM saved_audiences
WHERE bot_id = $1
ORDER BY lower(name);

-- name: CreateSavedAudience :one
-- Returns no row when the bot already has an audience with this name.
INSERT INTO saved_audiences (bot_id, name, conditions, created_by)
VALUES ($1, $2, $3, $4)
ON CONFLICT (bot_id, lower(name)) DO NOTHING
RETURNING *;

-- name: DeleteSavedAudience :one
DELETE FROM saved_audiences
WHERE id = $1 AND bot_id = $2
RETURNING name;
