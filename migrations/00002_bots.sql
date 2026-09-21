-- +goose Up
-- +goose StatementBegin

CREATE TABLE bots (
    id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id            uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name                 text NOT NULL,
    status               text NOT NULL DEFAULT 'pending'
                           CHECK (status IN ('pending','active','paused','archived')),
    base_url             text NOT NULL,
    schema_source        text NOT NULL
                           CHECK (schema_source IN ('remote','local','remote_with_override')),
    update_delivery      text NOT NULL DEFAULT 'direct'
                           CHECK (update_delivery IN ('direct','panel_proxy','hybrid')),
    telegram_token_enc   bytea,
    hmac_secret_enc      bytea NOT NULL,
    hmac_secret_prev_enc bytea,
    enc_key_id           text  NOT NULL,
    secret_rotated_at    timestamptz,
    last_seen_at         timestamptz,
    created_at           timestamptz NOT NULL DEFAULT now(),
    updated_at           timestamptz NOT NULL DEFAULT now(),
    archived_at          timestamptz
);
CREATE INDEX bots_tenant_idx ON bots (tenant_id);

CREATE TABLE bot_schemas (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    bot_id            uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
    schema_version    integer NOT NULL,
    schema_hash       text NOT NULL,
    document          jsonb NOT NULL,
    source            text NOT NULL,
    is_active         boolean NOT NULL DEFAULT false,
    dry_run_ok        boolean NOT NULL DEFAULT false,
    dry_run_at        timestamptz,
    validation_errors jsonb,
    fetched_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX bot_schemas_bot_idx ON bot_schemas (bot_id, fetched_at DESC);
-- Exactly one active schema per bot.
CREATE UNIQUE INDEX bot_schemas_one_active ON bot_schemas (bot_id) WHERE is_active;

CREATE TABLE audit_logs (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    bot_id        uuid REFERENCES bots(id) ON DELETE SET NULL,
    actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    action        text NOT NULL
                    CHECK (action IN ('action.execute','config.update','secret.view',
                                      'resource.create','resource.update','bot.status_change',
                                      'schema.import','schema.activate','dry_run')),
    target        text NOT NULL DEFAULT '',
    request       jsonb,
    result        jsonb,
    created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_logs_tenant_idx ON audit_logs (tenant_id, created_at DESC);

-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DROP TABLE IF EXISTS audit_logs;
DROP TABLE IF EXISTS bot_schemas;
DROP TABLE IF EXISTS bots;
-- +goose StatementEnd
