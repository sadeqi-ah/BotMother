import { useState } from "react"
import { useQuery } from "@tanstack/react-query"

import { observability } from "@/lib/api"
import { dailySeries } from "@/lib/eventSeries"
import type { SchemaEventDecl } from "@/lib/schema"
import { ErrorNotice, Section } from "@/components/page"
import { ChartCardLoading, DailyChart } from "./ChartCard"
import { PeriodPicker } from "./PeriodPicker"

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
    <Section
      title="Trends"
      action={<PeriodPicker value={days} onChange={setDays} />}
    >
      {q.isError ? (
        <ErrorNotice
          title="Could not load trends"
          error={q.error}
          onRetry={() => q.refetch()}
        />
      ) : (
        <>
          {(q.isLoading || active.length > 0) && (
            <div className="grid grid-cols-1 gap-3 @min-[40rem]/side-cards:grid-cols-2 @min-[60rem]/side-cards:gap-4">
              {q.isLoading ? (
                <>
                  <ChartCardLoading />
                  <ChartCardLoading />
                </>
              ) : (
                active.map((s) => (
                  <DailyChart
                    key={s.type}
                    title={s.title}
                    data={s.data}
                    zone="UTC"
                  />
                ))
              )}
            </div>
          )}
          {quiet.length > 0 && (
            <p className="px-1 text-[13px]/[18px] font-medium text-muted-foreground">
              No events in this period: {quiet.map((s) => s.title).join(", ")}
            </p>
          )}
        </>
      )}
    </Section>
  )
}
