import { UserMention } from "@/components/UserHoverCard"
import { useState } from "react"
import { useQuery, keepPreviousData } from "@tanstack/react-query"
import { HugeiconsIcon } from "@hugeicons/react"
import { ChartUpIcon } from "@hugeicons/core-free-icons"

import { cn } from "@workspace/ui/lib/utils"

import { observability, type EventItem } from "@/lib/api"
import type { SchemaEventDecl } from "@/lib/schema"
import { clock, dayLabel } from "@/lib/time"
import { DeltaTag } from "@/components/DashboardCards"
import { EmptyCard, ErrorCard, PageHeader, Pager, SkeletonRows, Tag } from "@/components/ton/ui"

interface EventTimelineProps {
  botId: string
  events: SchemaEventDecl[] // declared event types (for the filter)
}

const DAYS = 14
const DAY = 86_400_000

// EventTimeline: declared-type chips (I4), a 14-day volume chart from rollups,
// then the cursor-paginated stream grouped by day. Payloads are rendered as
// escaped text only (never HTML): a { title, fields } shape is laid out as
// chips; anything else collapses to a JSON block.
export function EventTimeline({ botId, events }: EventTimelineProps) {
  const [typeFilter, setTypeFilter] = useState<string>("")
  // Cursor stack: index 0 is page one (no cursor). Next pushes next_cursor.
  const [pageStack, setPageStack] = useState<string[]>([""])
  const pageIndex = pageStack.length - 1
  const cursor = pageStack[pageIndex]

  const { data, isLoading, isFetching, isError, error, refetch } = useQuery({
    queryKey: ["events", botId, typeFilter, cursor],
    queryFn: () => observability.events(botId, { type: typeFilter || undefined, cursor: cursor || undefined }),
    placeholderData: keepPreviousData,
  })

  const rows = data?.events ?? []
  const nextCursor = data?.next_cursor || null
  const titles = new Map(events.map((e) => [e.type, e.title || e.type]))

  const onFilter = (t: string) => {
    setTypeFilter(t)
    setPageStack([""]) // any filter change resets pagination
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Events" subtitle="Sent by the bot to /ingest · only types declared in the schema" />

      {events.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="ton-pill" data-active={typeFilter === ""} onClick={() => onFilter("")}>
            All
          </button>
          {events.map((e) => (
            <button
              key={e.type}
              type="button"
              className="ton-pill"
              data-active={typeFilter === e.type}
              onClick={() => onFilter(e.type)}
            >
              {e.title || e.type}
            </button>
          ))}
        </div>
      )}

      <VolumeChart botId={botId} type={typeFilter} />

      {isError && <ErrorCard title="Could not load events" error={error} onRetry={() => refetch()} />}
      {isLoading && <SkeletonRows rows={5} height={72} />}

      {!isLoading && !isError && rows.length === 0 && (
        <EmptyCard title="No events yet">
          {typeFilter ? `No “${titles.get(typeFilter)}” events have been recorded.` : "This bot has not reported any events yet."}
        </EmptyCard>
      )}

      {!isLoading && rows.length > 0 && <EventGroups rows={rows} titles={titles} dim={isFetching} />}

      {!isLoading && rows.length > 0 && (
        <Pager
          page={pageIndex + 1}
          canPrev={pageIndex > 0}
          canNext={!!nextCursor}
          busy={isFetching}
          onPrev={() => setPageStack((s) => (s.length > 1 ? s.slice(0, -1) : s))}
          onNext={() => nextCursor && setPageStack((s) => [...s, nextCursor])}
        />
      )}
    </div>
  )
}

// VolumeChart: daily totals for the last 14 days (rollups are per type/day,
// UTC). The headline is today's count with the change vs yesterday.
function VolumeChart({ botId, type }: { botId: string; type: string }) {
  const q = useQuery({
    queryKey: ["event-volume", botId],
    queryFn: async () => {
      const r = await observability.rollups(botId, DAYS)
      const now = Date.now()
      const days = Array.from({ length: DAYS }, (_, i) => new Date(now - (DAYS - 1 - i) * DAY).toISOString().slice(0, 10))
      return { rollups: r.rollups, days }
    },
  })

  if (q.isLoading) return <div className="ton-card h-[190px] animate-pulse" />
  if (q.isError || !q.data) return null

  const totals = new Map(q.data.days.map((d) => [d, 0]))
  for (const r of q.data.rollups) {
    if (type && r.type !== type) continue
    if (totals.has(r.day)) totals.set(r.day, totals.get(r.day)! + r.count)
  }
  const series = q.data.days.map((d) => totals.get(d)!)
  const max = Math.max(1, ...series)
  const today = series[DAYS - 1]
  const yesterday = series[DAYS - 2]
  const fmt = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" })

  return (
    <section className="ton-card flex flex-col gap-3 p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-[26px] leading-8 font-semibold tabular-nums">{today.toLocaleString()}</div>
          <div className="text-xs text-[var(--ton-text-2)]">events · today (UTC)</div>
        </div>
        {yesterday > 0 && (
          <span className="flex items-center gap-1.5 text-xs text-[var(--ton-text-2)]">
            <DeltaTag delta={(today - yesterday) / yesterday} /> vs yesterday
          </span>
        )}
      </div>
      <div className="flex h-[84px] items-end gap-1.5" role="img" aria-label={`Daily event counts, last ${DAYS} days`}>
        {series.map((v, i) => (
          <div
            key={q.data.days[i]}
            title={`${fmt(q.data.days[i])}: ${v.toLocaleString()}`}
            className="flex-1 rounded-md transition-[height] duration-300"
            style={{
              height: `${Math.max(4, (v / max) * 100)}%`,
              background: i === DAYS - 1 ? "var(--ton-sky)" : "rgb(46 155 240 / 38%)",
            }}
          />
        ))}
      </div>
      <div className="flex justify-between text-[11px] text-[var(--ton-text-3)]">
        <span>{fmt(q.data.days[0])}</span>
        <span>Today</span>
      </div>
    </section>
  )
}

function EventGroups({ rows, titles, dim }: { rows: EventItem[]; titles: Map<string, string>; dim: boolean }) {
  const groups: { day: string; items: EventItem[] }[] = []
  for (const e of rows) {
    const day = dayLabel(e.occurred_at)
    const last = groups[groups.length - 1]
    if (last && last.day === day) last.items.push(e)
    else groups.push({ day, items: [e] })
  }
  return (
    <div key={rows[0]?.id} className={cn("t-fade flex flex-col gap-3", dim && "opacity-60 transition-opacity")}>
      {groups.map((g) => (
        <section key={g.day} className="flex flex-col gap-2">
          <h3 className="px-1 text-xs font-medium text-[var(--ton-text-2)]">{g.day}</h3>
          <div className="ton-card overflow-hidden">
            {g.items.map((e, i) => (
              <EventRow key={e.id} event={e} title={titles.get(e.type) ?? e.type} first={i === 0} />
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}

function EventRow({ event, title, first }: { event: EventItem; title: string; first: boolean }) {
  const user = event.telegram_user_id
  const corr = event.correlation_id
  return (
    <div className={cn("flex gap-3 px-3.5 py-3", !first && "border-t border-[var(--ton-divider)]")}>
      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-[var(--ton-blue-wash)] text-[var(--ton-sky)]">
        <HugeiconsIcon icon={ChartUpIcon} className="size-5" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-[15px] font-medium">{title}</span>
          <span className="ton-mono text-xs text-[var(--ton-text-3)]">{event.type}</span>
          {event.time_suspicious && <Tag tone="amber">time suspicious</Tag>}
        </div>
        <EventPayload payload={event.payload} />
        {(user != null || corr) && (
          <div className="ton-mono text-xs text-[var(--ton-text-3)]">
            {user != null && <UserMention id={user} />}
            {user != null && corr && " · "}
            {corr && `corr ${corr}`}
          </div>
        )}
      </div>
      <span className="shrink-0 text-xs tabular-nums text-[var(--ton-text-2)]">{clock(event.occurred_at)}</span>
    </div>
  )
}

// EventPayload renders a { title, fields } shape as text + chips; anything else
// falls back to JSON. React escapes everything — no payload HTML ever runs.
function EventPayload({ payload }: { payload: unknown }) {
  if (payload == null) return null
  const obj = payload as Record<string, unknown>
  const title = typeof obj.title === "string" ? obj.title : null
  const fields =
    obj.fields && typeof obj.fields === "object" && !Array.isArray(obj.fields)
      ? (obj.fields as Record<string, unknown>)
      : null

  if (title || fields) {
    return (
      <>
        {title && <p className="text-sm text-[var(--ton-text-2)]">{title}</p>}
        {fields && (
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(fields).map(([k, v]) => (
              <span key={k} className="inline-flex h-6 items-center gap-1.5 rounded-lg bg-[var(--ton-hover)] px-2 text-xs">
                <span className="text-[var(--ton-text-2)]">{k}</span>
                <span className="max-w-[240px] truncate">{typeof v === "object" ? JSON.stringify(v) : String(v)}</span>
              </span>
            ))}
          </div>
        )}
      </>
    )
  }

  return <pre className="ton-code">{JSON.stringify(payload, null, 2)}</pre>
}
