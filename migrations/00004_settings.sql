-- +goose Up
-- +goose StatementBegin

-- Central bot settings (brief §36). The panel stores one settings row per bot;
-- the bot PULLS it via GET /api/v1/bots/{id}/config (config_delivery=pull).
-- values is the operator-supplied settings object, validated at write time
-- against the active schema's settings_schema (structural only, invariant I1).
-- config_version is a monotonically increasing integer bumped on every write so
-- the bot can cheaply detect a change (ETag/If-None-Match on the pull endpoint).
CREATE TABLE bot_settings (
    bot_id         uuid PRIMARY KEY REFERENCES bots(id) ON DELETE CASCADE,
    values         jsonb NOT NULL DEFAULT '{}'::jsonb,
    config_version bigint NOT NULL DEFAULT 1,
    updated_at     timestamptz NOT NULL DEFAULT now()
);

-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DROP TABLE IF EXISTS bot_settings;
-- +goose StatementEnd
