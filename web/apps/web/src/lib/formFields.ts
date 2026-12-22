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

/** RFC 3339 -> the local wall time a datetime-local input shows. */
export function isoToLocalInput(iso: unknown): string {
  if (typeof iso !== "string" || iso === "") return ""
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ""
  const p = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}

/** Local wall time -> RFC 3339 in UTC, as JSON Schema's date-time requires. */
export function localInputToIso(local: string): string | undefined {
  const d = new Date(local)
  return local === "" || Number.isNaN(d.getTime()) ? undefined : d.toISOString()
}
