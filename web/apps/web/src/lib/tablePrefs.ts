import type { SchemaColumn, SchemaFilter } from "./schema"

// Per-browser view preferences of one resource table: which columns are hidden
// and how many rows a page asks for.
export interface TablePrefs {
  hidden: string[]
  /** Unset = the resource's declared default_limit. */
  pageSize?: number
}

// Matches maxPageSize in panel/internal/api/admin/proxy.go.
export const PAGE_SIZES = [25, 50, 100, 200]

const key = (botId: string, resourceId: string) =>
  `botmother.table.${botId}.${resourceId}`

export function loadTablePrefs(botId: string, resourceId: string): TablePrefs {
  try {
    const v = JSON.parse(
      localStorage.getItem(key(botId, resourceId)) ?? "null"
    )
    return {
      hidden: Array.isArray(v?.hidden)
        ? v.hidden.filter((p: unknown) => typeof p === "string")
        : [],
      pageSize: PAGE_SIZES.includes(v?.pageSize) ? v.pageSize : undefined,
    }
  } catch {
    return { hidden: [] }
  }
}

export function saveTablePrefs(
  botId: string,
  resourceId: string,
  prefs: TablePrefs
) {
  try {
    localStorage.setItem(key(botId, resourceId), JSON.stringify(prefs))
  } catch {
    // Storage full or blocked: the choice still holds until reload.
  }
}

// A stale preference must never blank the table (e.g. a new schema version
// renamed every column that was still visible).
export function visibleColumns(columns: SchemaColumn[], hidden: string[]) {
  const shown = columns.filter((c) => !hidden.includes(c.path))
  return shown.length > 0 ? shown : columns
}

// A declared filter named "sort" whose options all read "<column path>:asc" or
// "<column path>:desc" drives the table headers. Anything else is an ordinary
// filter. The bot does the sorting; the panel only sends a declared option.
export function headerSort(
  filters: SchemaFilter[] | undefined,
  columns: SchemaColumn[]
): SchemaFilter | undefined {
  const f = filters?.find((x) => x.param === "sort")
  if (!f?.options?.length) return undefined
  const paths = new Set(columns.map((c) => c.path))
  const ok = f.options.every((o) => {
    const m = /^(.+):(asc|desc)$/.exec(o)
    return !!m && paths.has(m[1]!)
  })
  return ok ? f : undefined
}

// Header click cycles through the declared directions, then back to the bot's
// own order ("").
export function nextSort(
  options: string[],
  path: string,
  current: string
): string {
  const cycle = [`${path}:desc`, `${path}:asc`].filter((o) =>
    options.includes(o)
  )
  return cycle[cycle.indexOf(current) + 1] ?? ""
}
