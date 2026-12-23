import { useMemo } from "react"
import { useQuery } from "@tanstack/react-query"

import { fetchAllRows } from "./allRows"
import { useBotSchema } from "./botSchema"
import { getDottedValue } from "./renderers"
import { buildOptions } from "./rowOptions"
import type { OptionsFrom } from "./schema"

// ponytail: 1000 rows at most; add a search box if a bot needs more choices.
const MAX_ROWS = 1000

/** Choices for a form field, read live from the rows of a declared resource. */
export function useRowOptions(from: OptionsFrom | undefined, type?: string) {
  const bot = useBotSchema()
  const res = bot?.schema.resources.find((r) => r.id === from?.resource_id)
  const query = useQuery({
    queryKey: ["resource", bot?.botId, res?.id, "options"],
    enabled: !!bot && !!res,
    staleTime: 60_000,
    queryFn: () => fetchAllRows(bot!.botId, res!, {}, MAX_ROWS),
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
