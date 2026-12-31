import { useMemo } from "react"
import { queryOptions, useQueries, useQuery } from "@tanstack/react-query"

import { fetchAllRows } from "./allRows"
import { useBotSchema } from "./botSchema"
import { getDottedValue } from "./renderers"
import { buildOptions } from "./rowOptions"
import type { OptionsFrom } from "./schema"

// ponytail: 1000 rows at most; add a search box if a bot needs more choices.
const MAX_ROWS = 1000

type Bot = ReturnType<typeof useBotSchema>

const findResource = (bot: Bot, from: OptionsFrom | undefined) =>
  bot?.schema.resources.find((r) => r.id === from?.resource_id)

function rowsQuery(bot: Bot, from: OptionsFrom | undefined) {
  const res = findResource(bot, from)
  return queryOptions({
    queryKey: ["resource", bot?.botId, res?.id, "options"],
    enabled: !!bot && !!res,
    staleTime: 60_000,
    queryFn: () => fetchAllRows(bot!.botId, res!, {}, MAX_ROWS),
  })
}

const toOptions = (rows: unknown[], from: OptionsFrom, type?: string) =>
  buildOptions(
    rows.map((r) => [
      getDottedValue(r, from.value),
      getDottedValue(r, from.label),
    ]),
    type
  )

/** Choices for a form field, read live from the rows of a declared resource. */
export function useRowOptions(from: OptionsFrom | undefined, type?: string) {
  const bot = useBotSchema()
  const query = useQuery(rowsQuery(bot, from))
  const options = useMemo(
    () => (from && query.data ? toOptions(query.data.rows, from, type) : []),
    [query.data, from, type]
  )
  return {
    options,
    truncated: !!query.data?.truncated,
    loading: query.isLoading,
    failed: !!from && (!findResource(bot, from) || query.isError),
  }
}

/** The same for several fields at once, as texts. Null where it failed. */
export function useManyRowOptions(sources: OptionsFrom[]) {
  const bot = useBotSchema()
  const queries = useQueries({
    // Two fields may read the same resource, and useQueries wants it once.
    queries: [
      ...new Map(sources.map((from) => [from.resource_id, from])).values(),
    ].map((from) => rowsQuery(bot, from)),
    combine: (results) =>
      results.map((r) => ({ rows: r.data?.rows, failed: r.isError })),
  })
  const ids = [...new Set(sources.map((from) => from.resource_id))]
  return sources.map((from) => {
    const { rows, failed } = queries[ids.indexOf(from.resource_id)]!
    if (failed || !findResource(bot, from)) return null
    return rows ? toOptions(rows, from, "string") : []
  })
}
