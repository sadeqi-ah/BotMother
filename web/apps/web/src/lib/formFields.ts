// Text <-> typed value conversions for the schema form.

/** Splits pasted text into list items; integers also split on spaces. */
export function parseList(
  text: string,
  type: "integer" | "string"
): { items: (number | string)[]; invalid: string[] } {
  const parts = text
    .split(type === "integer" ? /[\s,،]+/ : /[\n,،]+/)
    .map((p) => p.trim())
    .filter(Boolean)
  if (type === "string") return { items: parts, invalid: [] }
  const items: number[] = []
  const invalid: string[] = []
  for (const p of parts) {
    const n = Number(p)
    if (/^[+-]?\d+$/.test(p) && Number.isSafeInteger(n)) items.push(n)
    else invalid.push(p)
  }
  return { items, invalid }
}

/** RFC 3339 -> the moment, or null when there is none. */
export function parseDateTime(iso: unknown): Date | null {
  if (typeof iso !== "string" || iso === "") return null
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? null : date
}
