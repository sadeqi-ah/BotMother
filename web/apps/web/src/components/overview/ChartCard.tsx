import type { ReactNode } from "react"

import { BarChart, type BarChartItem } from "@workspace/ui/components/bar-chart"
import { Card } from "@workspace/ui/components/card"
import { Skeleton } from "@workspace/ui/components/skeleton"

import type { DayCount } from "@/lib/eventSeries"

const shortDay = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  })

export function ChartCard({
  title,
  value,
  note,
  children,
}: {
  title: string
  value?: ReactNode
  note?: ReactNode
  children: ReactNode
}) {
  return (
    <Card className="px-5">
      <div className="flex items-start justify-between gap-3 text-[13px]/[18px] font-medium text-muted-foreground">
        <div className="min-w-0">
          <h3 dir="auto" className="truncate">
            {title}
          </h3>
          {value != null && (
            <div className="truncate text-[30px]/9 font-extrabold text-foreground tabular-nums">
              {value}
            </div>
          )}
        </div>
        {note && <div className="shrink-0">{note}</div>}
      </div>
      {children}
    </Card>
  )
}

export function ChartCardLoading() {
  return (
    <Card className="px-5" aria-busy>
      <div className="flex flex-col text-[13px]/[18px]">
        <Skeleton variant="text" className="w-24" />
        <span className="text-[30px]/9">
          <Skeleton variant="text" className="w-20" />
        </span>
      </div>
      <Skeleton className="h-36 w-full rounded-2xl" />
    </Card>
  )
}

/** One number a day, oldest first, with their total above. */
export function DailyChart({
  title,
  data,
  format = (n) => n.toLocaleString(),
  zone,
  value,
  note,
}: {
  title: string
  data: DayCount[]
  format?: (n: number) => string
  /** Whose midnight the days start at, when known. */
  zone?: string
  /** In place of the total. */
  value?: ReactNode
  note?: ReactNode
}) {
  // Only days that end at a known midnight can be told to be unfinished.
  const today = zone === "UTC" ? new Date().toISOString().slice(0, 10) : null
  const items: BarChartItem[] = data.map((d) => ({
    label: shortDay(d.day),
    value: d.count,
    partial: d.day === today,
  }))
  const total = data.reduce((sum, d) => sum + d.count, 0)

  return (
    <ChartCard
      title={title}
      value={value ?? format(total)}
      note={note ?? `Last ${data.length} days${zone ? ` · ${zone}` : ""}`}
    >
      <BarChart
        label={`${title} each day`}
        className="[--chart-height:8.5rem]"
        data={items}
        formatValue={format}
      />
    </ChartCard>
  )
}
