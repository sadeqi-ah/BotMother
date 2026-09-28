-- +goose Up
-- +goose StatementBegin

-- Per-bot display icon (brief: bots carry a name, base_url, and now an icon).
-- For MVP the value is a Hugeicons export name (e.g. "RobotIcon"); a later
-- iteration may switch to an uploaded logo, at which point this column can hold
-- a stored-asset reference instead. Empty string = fall back to a default icon
-- in the UI (never breaks rendering).
ALTER TABLE bots ADD COLUMN IF NOT EXISTS icon text NOT NULL DEFAULT '';

-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
ALTER TABLE bots DROP COLUMN IF EXISTS icon;
-- +goose StatementEnd
