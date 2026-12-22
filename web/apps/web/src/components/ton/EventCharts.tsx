import { useState } from "react"
import { useQuery } from "@tanstack/react-query"

import { observability } from "@/lib/api"
import type { SchemaEventDecl } from "@/lib/schema"
import { dailySeries, niceMax, type DayCount } from "@/lib/eventSeries"
import { Segmented } from "./Segmented"
import { ErrorCard } from "./ui"

type Range = "7" | "30" | "90"
const RANGES: { value: Range; label: string }[] = [
  { value: "7", label: "7d" },
  { value: "30", label: "30d" },
  { value: "90", label: "90d" },
]

const shortDay = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  })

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
  const [range, setRange] = useState<Range>("30")
  const days = Number(range)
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
        <Segmented
          ariaLabel="Chart period"
          options={RANGES}
          value={range}
          onChange={setRange}
        />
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
                <DailyColumns key={s.type} title={s.title} data={s.data} />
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

function DailyColumns({ title, data }: { title: string; data: DayCount[] }) {
  const [hover, setHover] = useState<number | null>(null)
  const total = data.reduce((a, d) => a + d.count, 0)
  const top = niceMax(Math.max(...data.map((d) => d.count)))
  const at = hover != null ? data[hover] : undefined

  return (
    <figure className="ton-card m-0 flex min-w-0 flex-col gap-3 p-4">
      {/* The header doubles as the readout: hovering a day swaps the total for
          that day's count, so nothing floats over neighbouring columns. */}
      <figcaption className="flex items-baseline justify-between gap-2">
        <span className="min-w-0 truncate text-sm font-semibold">{title}</span>
        <span className="shrink-0 text-xs text-[var(--ton-text-2)] tabular-nums">
          <b className="text-[17px] font-semibold text-[var(--ton-text)]">
            {(at?.count ?? total).toLocaleString()}
          </b>{" "}
          {at ? shortDay(at.day) : "total"}
        </span>
      </figcaption>

      <div aria-hidden className="flex gap-2 text-[11px] leading-none">
        <div className="flex h-[88px] flex-col justify-between text-right text-[var(--ton-text-2)] tabular-nums">
          <span>{top.toLocaleString()}</span>
          <span>0</span>
        </div>
        <div className="min-w-0 flex-1">
          <div
            className="flex h-[88px] border-y border-[var(--ton-divider)]"
            onPointerLeave={() => setHover(null)}
          >
            {data.map((d, i) => (
              <div
                key={d.day}
                className="flex h-full min-w-0 flex-1 items-end justify-center px-px"
                onPointerEnter={() => setHover(i)}
                onPointerDown={() => setHover(i)}
              >
                {d.count > 0 && (
                  <div
                    className="w-full max-w-6 rounded-t-[4px] bg-[var(--ton-sky)] transition-opacity"
                    style={{
                      height: `${(d.count / top) * 100}%`,
                      minHeight: 2,
                      opacity: hover == null || hover === i ? 1 : 0.45,
                    }}
                  />
                )}
              </div>
            ))}
          </div>
          <div className="mt-1.5 flex justify-between text-[var(--ton-text-2)]">
            <span>{shortDay(data[0]!.day)}</span>
            <span>{shortDay(data[data.length - 1]!.day)}</span>
          </div>
        </div>
      </div>

      <table className="sr-only">
        <caption>{title} per day (UTC)</caption>
        <tbody>
          {data.map((d) => (
            <tr key={d.day}>
              <th scope="row">{shortDay(d.day)}</th>
              <td>{d.count}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  )
}
