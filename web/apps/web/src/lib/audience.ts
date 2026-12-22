import type {
  AudienceField,
  AudienceRule,
  Conditions,
  JSONSchemaObject,
} from "./schema"

// A rule being typed may still lack its value. A draft is never sent: dropping
// or guessing an unfinished rule would silently widen the audience.
export type RuleDraft = Omit<AudienceRule, "value"> & {
  value?: string | number
}
export interface ConditionsDraft {
  match: "all" | "any"
  rules: RuleDraft[]
}

export const MAX_RULES = 20

export const OPS: Record<
  AudienceField["type"],
  { op: AudienceRule["op"]; label: string }[]
> = {
  number: [
    { op: "gte", label: "at least" },
    { op: "lte", label: "at most" },
    { op: "eq", label: "exactly" },
    { op: "neq", label: "not" },
  ],
  enum: [
    { op: "eq", label: "is" },
    { op: "neq", label: "is not" },
  ],
}

export function newRule(field: AudienceField): RuleDraft {
  return { field: field.field, op: OPS[field.type][0]!.op }
}

/** The finished conditions, or null while anything is missing or unknown. */
export function completeConditions(
  draft: unknown,
  fields: AudienceField[]
): Conditions | null {
  const d = draft as ConditionsDraft | null | undefined
  if (!d || typeof d !== "object" || !Array.isArray(d.rules)) return null
  if (d.match !== "all" && d.match !== "any") return null
  if (d.rules.length === 0 || d.rules.length > MAX_RULES) return null
  const rules: AudienceRule[] = []
  for (const { field, op, value } of d.rules) {
    const decl = fields.find((f) => f.field === field)
    if (!decl || !OPS[decl.type].some((o) => o.op === op)) return null
    if (value === undefined || value === "") return null
    if (decl.type === "number" && !Number.isFinite(value)) return null
    rules.push({ field, op, value })
  }
  return { match: d.match, rules }
}

export function parseConditions(
  json: string | undefined
): ConditionsDraft | undefined {
  if (!json) return undefined
  try {
    const v = JSON.parse(json)
    return Array.isArray(v?.rules) ? v : undefined
  } catch {
    return undefined
  }
}

/** False while a form holds an unfinished audience; submit must stay disabled. */
export function audienceReady(
  schema: JSONSchemaObject | undefined,
  value: Record<string, unknown>,
  fields: AudienceField[] | undefined
): boolean {
  if (!fields) return true // the form shows raw JSON; the bot validates it
  return Object.entries(schema?.properties ?? {}).every(
    ([name, p]) =>
      p.format !== "audience" ||
      value[name] == null ||
      completeConditions(value[name], fields) !== null
  )
}
