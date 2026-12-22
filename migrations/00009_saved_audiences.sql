-- +goose Up
-- +goose StatementBegin

-- Named audience conditions an operator built for one bot (DECISIONS L50).
-- The panel stores the conditions only, never the users they match (I3); the
-- bot evaluates them.
CREATE TABLE saved_audiences (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    bot_id      uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
    name        text NOT NULL,
    conditions  jsonb NOT NULL,
    created_by  uuid REFERENCES users(id) ON DELETE SET NULL,
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX saved_audiences_name_idx ON saved_audiences (bot_id, lower(name));

ALTER TABLE audit_logs DROP CONSTRAINT IF EXISTS audit_logs_action_check;
ALTER TABLE audit_logs ADD CONSTRAINT audit_logs_action_check CHECK (action IN (
    'action.execute', 'config.update', 'secret.view',
    'resource.create', 'resource.update', 'bot.status_change',
    'schema.import', 'schema.activate', 'dry_run',
    'member.add', 'member.role', 'member.remove', 'user.password_change',
    'audience.create', 'audience.delete'
));

-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DELETE FROM audit_logs WHERE action IN ('audience.create', 'audience.delete');
ALTER TABLE audit_logs DROP CONSTRAINT IF EXISTS audit_logs_action_check;
ALTER TABLE audit_logs ADD CONSTRAINT audit_logs_action_check CHECK (action IN (
    'action.execute', 'config.update', 'secret.view',
    'resource.create', 'resource.update', 'bot.status_change',
    'schema.import', 'schema.activate', 'dry_run',
    'member.add', 'member.role', 'member.remove', 'user.password_change'
));
DROP TABLE saved_audiences;
-- +goose StatementEnd
