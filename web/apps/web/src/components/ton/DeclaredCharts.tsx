import { useState } from "react"
import { keepPreviousData, useQuery } from "@tanstack/react-query"

import { ApiError, bots } from "@/lib/api"
import { formatPoint, parsePoints, type ChartPoint } from "@/lib/chartPoints"
import type { SchemaChart } from "@/lib/schema"
import { DailyColumns } from "./DailyColumns"
import { PeriodPicker } from "./PeriodPicker"
import { ErrorCard } from "./ui"

// Reports: the charts the schema declares, with points computed by the bot.
export function DeclaredCharts({
  botId,
  charts,
}: {
  botId: string
  charts: SchemaChart[]
}) {
  const [days, setDays] = useState(30)
  if (charts.length === 0) return null
  return (
    <section className="flex min-w-0 flex-col gap-2">
      <div className="flex items-center justify-between px-1">
        <h2 className="ton-section-title">Reports</h2>
        <PeriodPicker value={days} onChange={setDays} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {charts.map((c) => (
          <Chart key={c.id} botId={botId} chart={c} days={days} />
        ))}
      </div>
    </section>
  )
}

function Chart({
  botId,
  chart,
  days,
}: {
  botId: string
  chart: SchemaChart
  days: number
}) {
  const q = useQuery({
    queryKey: ["chart", botId, chart.id, days],
    queryFn: async () => {
      const points = parsePoints(await bots.getChart(botId, chart.id, days))
      if (!points)
        throw new ApiError(
          0,
          "chart_shape",
          "The bot's answer is not a list of {x, y} points.",
          false
        )
      return points
    },
    placeholderData: keepPreviousData,
  })
  if (q.isError)
    return (
      <ErrorCard
        title={`Could not load ${chart.title}`}
        error={q.error}
        onRetry={() => q.refetch()}
      />
    )
  if (!q.data)
    return (
      <div className="ton-card h-[180px] p-4">
        <div className="ton-skeleton h-3 w-24" />
      </div>
    )
  const format = (n: number) => formatPoint(chart.render, n)
  if (q.data.every((p) => p.y === 0))
    return (
      <figure className="ton-card m-0 flex min-h-[120px] flex-col gap-3 p-4">
        <figcaption className="text-sm font-semibold">{chart.title}</figcaption>
        <p className="m-auto text-sm text-[var(--ton-text-2)]">
          Nothing in this period.
        </p>
      </figure>
    )
  return chart.kind === "daily" ? (
    <DailyColumns
      title={chart.title}
      data={q.data.map((p) => ({ day: p.x, count: p.y }))}
      format={format}
    />
  ) : (
    <CategoryBars title={chart.title} points={q.data} format={format} />
  )
}

// CategoryBars: one hue, since length already carries the value and the name
// sits next to its bar. Every value is written out, so there is no axis.
function CategoryBars({
  title,
  points,
  format,
}: {
  title: string
  points: ChartPoint[]
  format: (n: number) => string
}) {
  const top = Math.max(...points.map((p) => p.y))
  return (
    <figure className="ton-card m-0 flex min-w-0 flex-col gap-3 p-4">
      <figcaption className="text-sm font-semibold">{title}</figcaption>
      <ul className="ton-scroll flex max-h-[180px] flex-col gap-2.5 overflow-y-auto pr-1">
        {points.map((p) => (
          <li key={p.x} className="flex flex-col gap-1">
            <div className="flex justify-between gap-3 text-xs">
              <span dir="auto" className="min-w-0 truncate">
                {p.x}
              </span>
              <span className="shrink-0 text-[var(--ton-text-2)] tabular-nums">
                {format(p.y)}
              </span>
            </div>
            <div
              aria-hidden
              className="h-2 min-w-0.5 rounded-r-[4px] bg-[var(--ton-sky)]"
              style={{ width: `${Math.max(0, (p.y / top) * 100)}%` }}
            />
          </li>
        ))}
      </ul>
    </figure>
  )
}
