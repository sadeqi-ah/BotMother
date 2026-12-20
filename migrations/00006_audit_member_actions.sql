-- +goose Up
-- +goose StatementBegin

-- Panel-admin audit actions for member management and self-service password
-- change (DECISIONS L34/L35/L40). The CHECK whitelist is the source of truth
-- for allowed actions; inserting an unlisted action fails (and the best-effort
-- audit helpers would swallow that error), so every new action must be added
-- here first.
ALTER TABLE audit_logs DROP CONSTRAINT IF EXISTS audit_logs_action_check;
ALTER TABLE audit_logs ADD CONSTRAINT audit_logs_action_check CHECK (action IN (
    'action.execute', 'config.update', 'secret.view',
    'resource.create', 'resource.update', 'bot.status_change',
    'schema.import', 'schema.activate', 'dry_run',
    'member.add', 'member.role', 'member.remove', 'user.password_change'
));

-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DELETE FROM audit_logs
WHERE action IN ('member.add', 'member.role', 'member.remove', 'user.password_change');
ALTER TABLE audit_logs DROP CONSTRAINT IF EXISTS audit_logs_action_check;
ALTER TABLE audit_logs ADD CONSTRAINT audit_logs_action_check CHECK (action IN (
    'action.execute', 'config.update', 'secret.view',
    'resource.create', 'resource.update', 'bot.status_change',
    'schema.import', 'schema.activate', 'dry_run'
));
-- +goose StatementEnd
