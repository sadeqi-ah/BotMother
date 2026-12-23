import { useState } from "react"
import { useQuery } from "@tanstack/react-query"

import { observability } from "@/lib/api"
import type { SchemaEventDecl } from "@/lib/schema"
import { dailySeries } from "@/lib/eventSeries"
import { DailyColumns } from "./DailyColumns"
import { PeriodPicker } from "./PeriodPicker"
import { ErrorCard } from "./ui"

// Trends: one small column chart per event type the schema declares, from the
// panel's own daily rollups. Separate charts rather than stacked series, since
// event types differ in scale and a schema may declare any number of them.
export function EventCharts({
  botId,
  decls,
}: {
  botId: string
  decls: SchemaEventDecl[]
}) {
  const [days, setDays] = useState(30)
  const q = useQuery({
    queryKey: ["event-charts", botId, days],
    // "now" is taken at fetch time so render stays pure.
    queryFn: async () => ({
      ...(await observability.rollups(botId, days)),
      now: Date.now(),
    }),
  })
  if (decls.length === 0) return null

  const series = q.data
    ? decls.map((d) => ({
        ...d,
        data: dailySeries(q.data.rollups, d.type, days, q.data.now),
      }))
    : []
  const active = series.filter((s) => s.data.some((d) => d.count > 0))
  const quiet = series.filter((s) => !active.includes(s))

  return (
    <section className="flex min-w-0 flex-col gap-2">
      <div className="flex items-center justify-between px-1">
        <h2 className="ton-section-title">Trends</h2>
        <PeriodPicker value={days} onChange={setDays} />
      </div>
      {q.isError ? (
        <ErrorCard
          title="Could not load trends"
          error={q.error}
          onRetry={() => q.refetch()}
        />
      ) : q.isLoading ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {[0, 1].map((i) => (
            <div key={i} className="ton-card h-[180px] p-4">
              <div className="ton-skeleton h-3 w-24" />
            </div>
          ))}
        </div>
      ) : (
        <>
          {active.length > 0 && (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {active.map((s) => (
                <DailyColumns key={s.type} title={s.title}
                  data={s.data}
                  zone="UTC"
                />
              ))}
            </div>
          )}
          {quiet.length > 0 && (
            <p className="px-1 text-xs text-[var(--ton-text-2)]">
              No events in this period: {quiet.map((s) => s.title).join(", ")}
            </p>
          )}
        </>
      )}
    </section>
  )
}
