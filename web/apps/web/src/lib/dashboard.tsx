import type { ReactNode } from "react"
import { useQuery } from "@tanstack/react-query"

import { observability, bots } from "@/lib/api"
import type { SchemaDashboardCard } from "@/lib/schema"
import { getDottedValue } from "@/lib/renderers"
import { CellRenderer } from "@/components/renderers/CellRenderer"

// Dashboard cards come only from schema.dashboard[] (I10). Two shapes: an
// `events` counter summed from rollups over window_days, and a `resource` value
// read through the proxy with a dotted field_path. A failed card yields null
// (rendered as a neutral em-dash), never a toast.

export interface CardValue {
  loading: boolean
  /** Rendered value, or null when the probe failed / returned nothing. */
  value: ReactNode | null
  /** Change vs the previous window, events cards only (fraction, 0.18 = +18%). */
  delta?: number
}

const DAY = 86_400_000

function isoDay(ms: number) {
  return new Date(ms).toISOString().slice(0, 10)
}

export function useCardValue(
  botId: string,
  card: SchemaDashboardCard | undefined
): CardValue {
  const isEvents = card?.source === "events"
  const isResource = card?.source === "resource" && !!card.resource_id
  const windowDays = card?.window_days ?? 30

  // Fetch two windows so the tile can show a delta against the previous one.
  // The cutoff is fixed at fetch time so render stays pure.
  const ev = useQuery({
    queryKey: ["dashboard-events", botId, card?.event_type, windowDays * 2],
    queryFn: async () => ({
      ...(await observability.rollups(botId, windowDays * 2)),
      cutoff: isoDay(Date.now() - (windowDays - 1) * DAY),
    }),
    enabled: isEvents,
  })
  const res = useQuery({
    queryKey: ["dashboard-resource", botId, card?.resource_id],
    queryFn: () => bots.getResource(botId, card!.resource_id!),
    enabled: isResource,
  })

  if (!card) return { loading: false, value: null }

  if (isEvents) {
    if (ev.isLoading) return { loading: true, value: null }
    if (ev.isError) return { loading: false, value: null }
    const cutoff = ev.data!.cutoff
    let cur = 0
    let prev = 0
    for (const r of ev.data?.rollups ?? []) {
      if (card.event_type && r.type !== card.event_type) continue
      if (r.day >= cutoff) cur += r.count
      else prev += r.count
    }
    return {
      loading: false,
      value: cur.toLocaleString(),
      // The API clamps to 365 days, so beyond 182 the previous window is partial.
      delta: prev > 0 && windowDays <= 182 ? (cur - prev) / prev : undefined,
    }
  }

  if (isResource) {
    if (res.isLoading) return { loading: true, value: null }
    const v = card.field_path
      ? getDottedValue(res.data, card.field_path)
      : undefined
    if (res.isError || v == null) return { loading: false, value: null }
    // A plain count reads better grouped: 12,345.
    if (typeof v === "number" && (!card.render || card.render === "text"))
      return { loading: false, value: v.toLocaleString() }
    return {
      loading: false,
      value: <CellRenderer render={card.render} value={v} />,
    }
  }

  return { loading: false, value: null }
}

export function cardCaption(card: SchemaDashboardCard) {
  return card.source === "events"
    ? `${card.title} · ${card.window_days ?? 30}d`
    : card.title
}
