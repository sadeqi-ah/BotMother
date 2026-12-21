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
