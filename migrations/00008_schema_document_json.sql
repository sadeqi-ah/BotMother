-- +goose Up
-- jsonb normalises objects (keys re-sorted shortest-first, duplicates dropped),
-- which scrambles the property order a bot author chose for input_schema and
-- settings_schema forms. `json` stores the document text verbatim, so the
-- panel serves fields in declared order. Nothing queries inside the column.
--
-- Rows already stored were normalised on insert; their original order is
-- gone. Re-fetching the schema (Bots → Schema → Fetch) restores it.
ALTER TABLE bot_schemas ALTER COLUMN document TYPE json USING document::json;

-- +goose Down
ALTER TABLE bot_schemas ALTER COLUMN document TYPE jsonb USING document::jsonb;
