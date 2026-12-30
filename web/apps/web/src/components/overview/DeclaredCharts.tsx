import { useState } from "react"
import { keepPreviousData, useQuery } from "@tanstack/react-query"

import { BarList } from "@workspace/ui/components/bar-list"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
} from "@workspace/ui/components/empty"
import { ScrollArea } from "@workspace/ui/components/scroll-area"

import { ApiError, bots } from "@/lib/api"
import { formatPoint, parsePoints } from "@/lib/chartPoints"
import type { SchemaChart } from "@/lib/schema"
import { ErrorNotice, Section } from "@/components/page"
import { ChartCard, ChartCardLoading, DailyChart } from "./ChartCard"
import { PeriodPicker } from "./PeriodPicker"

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
    <Section
      title="Reports"
      action={<PeriodPicker value={days} onChange={setDays} />}
    >
      <div className="grid grid-cols-1 gap-3 @min-[40rem]/side-cards:grid-cols-2 @min-[60rem]/side-cards:gap-4">
        {charts.map((c) => (
          <Chart key={c.id} botId={botId} chart={c} days={days} />
        ))}
      </div>
    </Section>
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
      <ErrorNotice
        title={`Could not load ${chart.title}`}
        error={q.error}
        onRetry={() => q.refetch()}
      />
    )
  if (!q.data) return <ChartCardLoading />
  const format = (n: number) => formatPoint(chart.render, n)
  if (q.data.every((p) => p.y === 0))
    return (
      <ChartCard title={chart.title}>
        <Empty>
          <EmptyHeader>
            <EmptyDescription>Nothing in this period.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      </ChartCard>
    )
  if (chart.kind === "daily")
    return (
      <DailyChart
        title={chart.title}
        data={q.data.map((p) => ({ day: p.x, count: p.y }))}
        format={format}
      />
    )
  return (
    <ChartCard title={chart.title}>
      <ScrollArea className="max-h-56">
        <BarList
          data={q.data.map((p) => ({ label: p.x, value: p.y }))}
          formatValue={format}
        />
      </ScrollArea>
    </ChartCard>
  )
}
