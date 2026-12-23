import { bots } from "./api"
import { getDottedValue } from "./renderers"
import type { SchemaResource } from "./schema"

// Matches maxPageSize in panel/internal/api/admin/proxy.go.
const PAGE = 200

/** Reads a resource page by page, up to `maxRows`. `truncated` = more exist. */
export async function fetchAllRows(
  botId: string,
  resource: SchemaResource,
  filters: Record<string, string>,
  maxRows: number
): Promise<{ rows: unknown[]; truncated: boolean }> {
  const rows: unknown[] = []
  const paged = resource.request.pagination === "cursor"
  let cursor = ""
  do {
    const params: Record<string, string> = { ...filters }
    if (paged) params.limit = String(PAGE)
    if (cursor) params.cursor = cursor
    const data = await bots.getResource(botId, resource.id, params)
    const page = getDottedValue(data, resource.rows_path)
    if (!Array.isArray(page)) throw new Error("rows_path is not an array")
    rows.push(...page)
    const next = paged
      ? ((data as { next_cursor?: string }).next_cursor ?? "")
      : ""
    // An empty page or a repeated cursor would never end.
    if (page.length === 0 || next === cursor) cursor = ""
    else cursor = next
  } while (cursor && rows.length < maxRows)
  return {
    rows: rows.slice(0, maxRows),
    truncated: cursor !== "" || rows.length > maxRows,
  }
}
