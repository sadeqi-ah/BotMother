import { useMemo } from "react"
import { useQuery } from "@tanstack/react-query"

import { bots } from "./api"
import { useBotSchema } from "./botSchema"
import { getDottedValue } from "./renderers"
import { buildOptions } from "./rowOptions"
import type { OptionsFrom } from "./schema"

const PAGE = 200
// ponytail: 1000 rows at most; add a search box if a bot needs more choices.
const MAX_PAGES = 5

/** Choices for a form field, read live from the rows of a declared resource. */
export function useRowOptions(from: OptionsFrom | undefined, type?: string) {
  const bot = useBotSchema()
  const res = bot?.schema.resources.find((r) => r.id === from?.resource_id)
  const query = useQuery({
    queryKey: ["resource", bot?.botId, res?.id, "options"],
    enabled: !!bot && !!res,
    staleTime: 60_000,
    queryFn: async () => {
      const rows: unknown[] = []
      const paged = res!.request.pagination === "cursor"
      let cursor = ""
      for (let i = 0; i < MAX_PAGES; i++) {
        const params: Record<string, string> = {}
        if (paged) params.limit = String(PAGE)
        if (cursor) params.cursor = cursor
        const data = await bots.getResource(bot!.botId, res!.id, params)
        const page = getDottedValue(data, res!.rows_path)
        if (!Array.isArray(page)) throw new Error("rows_path is not an array")
        rows.push(...page)
        cursor = paged
          ? ((data as { next_cursor?: string }).next_cursor ?? "")
          : ""
        if (!cursor) break
      }
      return { rows, truncated: cursor !== "" }
    },
  })
  const options = useMemo(
    () =>
      from && query.data
        ? buildOptions(
            query.data.rows.map((r) => [
              getDottedValue(r, from.value),
              getDottedValue(r, from.label),
            ]),
            type
          )
        : [],
    [query.data, from, type]
  )
  return {
    options,
    truncated: !!query.data?.truncated,
    loading: query.isLoading,
    failed: !!from && (!res || query.isError),
  }
}
