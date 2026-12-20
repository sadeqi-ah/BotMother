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

-- name: GetUserByID :one
SELECT * FROM users WHERE id = $1;

-- name: UpdateUserPassword :exec
UPDATE users SET password_hash = $2 WHERE id = $1;

-- name: ListTenantMembers :many
-- Members of one tenant with their user profile (tenant-scoped, brief §5).
SELECT m.user_id, u.email, u.name, m.role, m.created_at
FROM tenant_memberships m
JOIN users u ON u.id = m.user_id
WHERE m.tenant_id = $1
ORDER BY m.created_at;

-- name: CountTenantOwners :one
SELECT count(*) FROM tenant_memberships
WHERE tenant_id = $1 AND role = 'owner';

-- name: UpdateMembershipRole :execrows
-- Race-safe last-owner guard (L34): the CTE row-locks every owner of the
-- tenant, so two concurrent demotions serialise; the second re-reads, sees one
-- owner left, and matches zero rows. 0 rows on an existing member = last_owner.
WITH owners AS (
    SELECT o.user_id FROM tenant_memberships o
    WHERE o.tenant_id = sqlc.arg(tenant_id) AND o.role = 'owner'
    FOR UPDATE
)
UPDATE tenant_memberships m SET role = sqlc.arg(role)
WHERE m.tenant_id = sqlc.arg(tenant_id) AND m.user_id = sqlc.arg(user_id)
  AND (m.role <> 'owner'
       OR sqlc.arg(role)::text = 'owner'
       OR (SELECT count(*) FROM owners) > 1);

-- name: DeleteMembership :execrows
-- Same last-owner guard as UpdateMembershipRole.
WITH owners AS (
    SELECT o.user_id FROM tenant_memberships o
    WHERE o.tenant_id = sqlc.arg(tenant_id) AND o.role = 'owner'
    FOR UPDATE
)
DELETE FROM tenant_memberships m
WHERE m.tenant_id = sqlc.arg(tenant_id) AND m.user_id = sqlc.arg(user_id)
  AND (m.role <> 'owner' OR (SELECT count(*) FROM owners) > 1);

-- name: ListTenantsForUser :many
-- Every tenant the user belongs to, for the tenant switcher (decision L6).
SELECT t.id AS tenant_id, t.name, t.slug, m.role
FROM tenant_memberships m
JOIN tenants t ON t.id = m.tenant_id
WHERE m.user_id = $1 AND t.status = 'active'
ORDER BY t.name;
