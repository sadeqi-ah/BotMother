-- +goose Up
-- +goose StatementBegin

-- Until this migration the panel stored write and settings bodies in
-- audit_logs.request verbatim, including fields a bot declares
-- "format":"secret" (settings_schema, or an action/create/update
-- input_schema), and any role can read the audit log. New rows are redacted
-- by the panel (redactSecrets); this rewrites the old ones the same way.
--
-- A key counts as secret for a bot if ANY schema version that bot ever served
-- marks it secret anywhere (`$.**.properties`), so a field that was secret in
-- an older schema is scrubbed too. Only top-level request keys are touched,
-- matching the panel's flat-secret rule. Irreversible by design.
WITH secret_keys AS (
    SELECT DISTINCT s.bot_id, p.key
    FROM bot_schemas s,
         jsonb_path_query(s.document, 'strict $.**.properties') AS props(obj),
         jsonb_each(CASE WHEN jsonb_typeof(props.obj) = 'object'
                         THEN props.obj ELSE '{}'::jsonb END) AS p(key, val)
    WHERE jsonb_typeof(p.val) = 'object' AND p.val->>'format' = 'secret'
)
UPDATE audit_logs a
SET request = (
    SELECT jsonb_object_agg(
               e.k,
               CASE WHEN e.v <> 'null'::jsonb
                         AND EXISTS (SELECT 1 FROM secret_keys sk
                                     WHERE sk.bot_id = a.bot_id AND sk.key = e.k)
                    THEN '"[redacted]"'::jsonb
                    ELSE e.v END)
    FROM jsonb_each(a.request) AS e(k, v)
)
WHERE a.bot_id IS NOT NULL
  AND a.action IN ('config.update', 'action.execute', 'resource.create', 'resource.update')
  AND jsonb_typeof(a.request) = 'object'
  AND EXISTS (SELECT 1 FROM secret_keys sk
              WHERE sk.bot_id = a.bot_id
                AND a.request ? sk.key
                AND a.request->sk.key <> 'null'::jsonb
                AND a.request->sk.key <> '"[redacted]"'::jsonb);

-- +goose StatementEnd

-- +goose Down
-- Redacted values cannot be restored.
SELECT 1;
