-- name: CreateTenant :one
INSERT INTO tenants (name, slug)
VALUES ($1, $2)
RETURNING *;

-- name: CreateUser :one
INSERT INTO users (email, password_hash, name)
VALUES ($1, $2, $3)
RETURNING *;

-- name: GetUserByEmail :one
SELECT * FROM users WHERE email = $1;

-- name: CountUsers :one
SELECT count(*) FROM users;

-- name: CreateMembership :exec
INSERT INTO tenant_memberships (tenant_id, user_id, role)
VALUES ($1, $2, $3);

-- name: ListMembershipsForUser :many
SELECT tenant_id, user_id, role, created_at
FROM tenant_memberships
WHERE user_id = $1
ORDER BY created_at;

-- name: GetMembership :one
SELECT tenant_id, user_id, role, created_at
FROM tenant_memberships
WHERE tenant_id = $1 AND user_id = $2;

-- name: CreateSession :one
INSERT INTO sessions (id, user_id, tenant_id, expires_at)
VALUES ($1, $2, $3, $4)
RETURNING *;

-- name: GetSession :one
SELECT * FROM sessions
WHERE id = $1 AND expires_at > now();

-- name: SetSessionTenant :exec
UPDATE sessions SET tenant_id = $2 WHERE id = $1;

-- name: DeleteSession :exec
DELETE FROM sessions WHERE id = $1;

-- name: DeleteExpiredSessions :exec
DELETE FROM sessions WHERE expires_at <= now();
