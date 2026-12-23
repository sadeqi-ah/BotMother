import { useState } from "react"

import { niceMax, type DayCount } from "@/lib/eventSeries"

const shortDay = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  })

const compact = new Intl.NumberFormat(undefined, { notation: "compact" })

// DailyColumns: one series, one column per day, oldest first.
export function DailyColumns({
  title,
  data,
  format = (n) => n.toLocaleString(),
  zone,
}: {
  title: string
  data: DayCount[]
  format?: (n: number) => string
  /** Whose midnight the days start at, when known. */
  zone?: string
}) {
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
            {format(at?.count ?? total)}
          </b>{" "}
          {at ? shortDay(at.day) : "total"}
        </span>
      </figcaption>

      <div aria-hidden className="flex gap-2 text-[11px] leading-none">
        <div className="flex h-[88px] flex-col justify-between text-right text-[var(--ton-text-2)] tabular-nums">
          <span>{compact.format(top)}</span>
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
        <caption>{title} per day{zone && ` (${zone})`}</caption>
        <tbody>
          {data.map((d) => (
            <tr key={d.day}>
              <th scope="row">{shortDay(d.day)}</th>
              <td>{format(d.count)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  )
}
