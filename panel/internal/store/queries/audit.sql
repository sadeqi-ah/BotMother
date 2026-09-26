-- name: InsertAudit :exec
INSERT INTO audit_logs (
    tenant_id, bot_id, actor_user_id, action, target, request, result
) VALUES ($1, $2, $3, $4, $5, $6, $7);

-- name: ListAudit :many
SELECT id, tenant_id, bot_id, actor_user_id, action, target,
       request, result, created_at
FROM audit_logs
WHERE tenant_id = $1
ORDER BY created_at DESC
LIMIT $2;

-- name: ListAuditForBot :many
-- Tenant-scoped AND bot-scoped: the audit trail for one bot's writes/actions.
SELECT id, tenant_id, bot_id, actor_user_id, action, target,
       request, result, created_at
FROM audit_logs
WHERE tenant_id = $1 AND bot_id = $2
ORDER BY created_at DESC
LIMIT $3;
