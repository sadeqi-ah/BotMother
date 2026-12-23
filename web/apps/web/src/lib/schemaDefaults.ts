import type { JSONSchemaObject } from "./schema"

// schemaDefaults returns the declared `default` of every property, so a
// form opens showing (and submitting) what the bot would assume anyway.
// Without it an on-by-default switch rendered off, and submitting the form
// silently kept the bot's default instead of what the operator saw.
//
// Secret fields are skipped: their default would be a credential in the
// schema, and the settings form must only ever send a secret the operator
// typed. A default whose JSON type doesn't match the property is skipped
// too, so a sloppy schema can't seed a string into a number input.
export function schemaDefaults(
  schema: JSONSchemaObject | undefined
): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [name, p] of Object.entries(schema?.properties ?? {})) {
    const d = p.default
    if (d === undefined || d === null || p.format === "secret") continue
    if (matchesType(p.type, d, p.enum)) out[name] = d
  }
  return out
}

function matchesType(
  type: string | undefined,
  v: unknown,
  enumValues?: string[]
): boolean {
  if (enumValues && !enumValues.includes(String(v))) return false
  switch (type) {
    case "boolean":
      return typeof v === "boolean"
    case "integer":
      return typeof v === "number" && Number.isInteger(v)
    case "number":
      return typeof v === "number" && Number.isFinite(v)
    case "string":
      return typeof v === "string"
    case "array":
      return Array.isArray(v)
    case "object":
      return typeof v === "object" && v !== null && !Array.isArray(v)
    default:
      // No declared type: accept JSON scalars only.
      return ["string", "number", "boolean"].includes(typeof v)
  }
}

// withDefaults overlays stored values on the defaults: a stored value always
// wins, a key the operator never saved shows its declared default.
export function withDefaults(
  schema: JSONSchemaObject | undefined,
  stored: Record<string, unknown>
): Record<string, unknown> {
  return { ...schemaDefaults(schema), ...stored }
}

// rowFormValues seeds an edit form from the row being edited: every declared
// property the row carries with a matching type. Secrets are never seeded
// (a row shouldn't carry one, and the form must only send one the operator
// typed); mistyped or missing fields fall back to nothing, not to the
// schema default, because a default is not what the row currently holds.
export function rowFormValues(
  schema: JSONSchemaObject | undefined,
  row: unknown
): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  if (!row || typeof row !== "object") return out
  const r = row as Record<string, unknown>
  for (const [name, p] of Object.entries(schema?.properties ?? {})) {
    const v = r[name]
    if (v === undefined || v === null || p.format === "secret") continue
    if (matchesType(p.type, v, p.enum)) out[name] = v
  }
  return out
}

// changedFields is the PATCH body: only keys whose value differs from what
// the form opened with. Untouched fields stay out, so an edit can't revert a
// concurrent change to a field the operator never looked at. A key cleared
// to undefined is dropped (blank means "leave as is"). Clearing a stored secret
// is always kept: its value was never shown, so the form can't have known it.
export function changedFields(
  initial: Record<string, unknown>,
  current: Record<string, unknown>,
  schema?: JSONSchemaObject
): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(current)) {
    if (v === undefined) continue
    // Cleared, but it was empty to begin with.
    if (
      v === null &&
      initial[k] === undefined &&
      !schema?.properties?.[k]?.["x-secret-set"]
    )
      continue
    if (JSON.stringify(v) !== JSON.stringify(initial[k])) out[k] = v
  }
  return out
}
