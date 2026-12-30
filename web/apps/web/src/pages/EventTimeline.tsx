import { useState } from "react"
import { useQuery, keepPreviousData } from "@tanstack/react-query"
import { HugeiconsIcon } from "@hugeicons/react"
import { Activity01Icon } from "@hugeicons/core-free-icons"

import { Badge } from "@workspace/ui/components/badge"
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemSection,
  ItemSectionLabel,
  ItemTitle,
} from "@workspace/ui/components/item"
import { Pager } from "@workspace/ui/components/pagination"
import {
  ToggleGroup,
  ToggleGroupItem,
} from "@workspace/ui/components/toggle-group"
import { ToolCallData } from "@workspace/ui/components/tool-call"
import { cn } from "@workspace/ui/lib/utils"

import { observability, type EventItem } from "@/lib/api"
import type { SchemaEventDecl } from "@/lib/schema"
import { clock, dayLabel } from "@/lib/time"
import { ChartCardLoading, DailyChart } from "@/components/overview/ChartCard"
import { Change } from "@/components/overview/DashboardCards"
import {
  EmptyCard,
  ErrorNotice,
  LoadingRows,
  PageTitle,
} from "@/components/page"
import { UserMention } from "@/components/UserHoverCard"

interface EventTimelineProps {
  botId: string
  events: SchemaEventDecl[] // declared event types (for the filter)
}

const ALL = "__all__"
const DAYS = 14
const DAY = 86_400_000

// EventTimeline: declared-type toggles (I4), a 14-day volume chart from rollups,
// then the cursor-paginated stream grouped by day. Payloads are rendered as
// escaped text only (never HTML): a { title, fields } shape is laid out as
// badges; anything else falls back to a JSON block.
export function EventTimeline({ botId, events }: EventTimelineProps) {
  const [typeFilter, setTypeFilter] = useState<string>("")
  // Cursor stack: index 0 is page one (no cursor). Next pushes next_cursor.
  const [pageStack, setPageStack] = useState<string[]>([""])
  const pageIndex = pageStack.length - 1
  const cursor = pageStack[pageIndex]

  const { data, isLoading, isFetching, isError, error, refetch } = useQuery({
    queryKey: ["events", botId, typeFilter, cursor],
    queryFn: () =>
      observability.events(botId, {
        type: typeFilter || undefined,
        cursor: cursor || undefined,
      }),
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
    <>
      <PageTitle
        title="Events"
        description="What the bot reported, for the types its schema declares"
      />

      {events.length > 0 && (
        <ToggleGroup
          type="single"
          size="sm"
          aria-label="Type of event"
          value={typeFilter || ALL}
          onValueChange={(v) => onFilter(v === ALL ? "" : v)}
        >
          <ToggleGroupItem value={ALL}>All</ToggleGroupItem>
          {events.map((e) => (
            <ToggleGroupItem key={e.type} value={e.type}>
              {e.title || e.type}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      )}

      <VolumeChart botId={botId} type={typeFilter} />

      {isError && (
        <ErrorNotice
          title="Could not load events"
          error={error}
          onRetry={() => refetch()}
        />
      )}
      {isLoading && <LoadingRows />}

      {!isLoading && !isError && rows.length === 0 && (
        <EmptyCard title="No events yet">
          {typeFilter
            ? `No “${titles.get(typeFilter)}” events have been recorded.`
            : "This bot has not reported any events yet."}
        </EmptyCard>
      )}

      {!isLoading && rows.length > 0 && (
        <EventGroups rows={rows} titles={titles} dim={isFetching} />
      )}

      {!isLoading && rows.length > 0 && (
        <Pager
          page={pageIndex + 1}
          hasNext={!!nextCursor}
          loading={isFetching}
          onPageChange={(page) => {
            if (page <= pageIndex) setPageStack(pageStack.slice(0, page))
            else if (nextCursor) setPageStack([...pageStack, nextCursor])
          }}
        />
      )}
    </>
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
      const days = Array.from({ length: DAYS }, (_, i) =>
        new Date(now - (DAYS - 1 - i) * DAY).toISOString().slice(0, 10)
      )
      return { rollups: r.rollups, days }
    },
  })

  if (q.isLoading) return <ChartCardLoading />
  if (q.isError || !q.data) return null

  const totals = new Map(q.data.days.map((d) => [d, 0]))
  for (const r of q.data.rollups) {
    if (type && r.type !== type) continue
    if (totals.has(r.day)) totals.set(r.day, totals.get(r.day)! + r.count)
  }
  const data = q.data.days.map((day) => ({ day, count: totals.get(day)! }))
  const today = data[DAYS - 1].count
  const yesterday = data[DAYS - 2].count

  return (
    <DailyChart
      title="Events today (UTC)"
      data={data}
      zone="UTC"
      value={today.toLocaleString()}
      note={
        yesterday > 0 ? (
          <>
            <Change delta={(today - yesterday) / yesterday} /> vs yesterday
          </>
        ) : undefined
      }
    />
  )
}

function EventGroups({
  rows,
  titles,
  dim,
}: {
  rows: EventItem[]
  titles: Map<string, string>
  dim: boolean
}) {
  const groups: { day: string; items: EventItem[] }[] = []
  for (const e of rows) {
    const day = dayLabel(e.occurred_at)
    const last = groups[groups.length - 1]
    if (last && last.day === day) last.items.push(e)
    else groups.push({ day, items: [e] })
  }
  return (
    <div
      key={rows[0]?.id}
      className={cn(
        "flex flex-col gap-4 transition-opacity",
        dim && "opacity-60"
      )}
    >
      {groups.map((g) => (
        <ItemSection key={g.day}>
          <ItemSectionLabel>{g.day}</ItemSectionLabel>
          <ItemGroup>
            {g.items.map((e) => (
              <EventRow
                key={e.id}
                event={e}
                title={titles.get(e.type) ?? e.type}
              />
            ))}
          </ItemGroup>
        </ItemSection>
      ))}
    </div>
  )
}

function EventRow({ event, title }: { event: EventItem; title: string }) {
  const user = event.telegram_user_id
  const corr = event.correlation_id
  return (
    <Item className="items-start">
      <ItemMedia variant="image" className="my-1.5">
        <HugeiconsIcon icon={Activity01Icon} strokeWidth={2} />
      </ItemMedia>
      <ItemContent className="gap-1.5">
        <ItemTitle dir="auto">
          {title}
          {event.time_suspicious && (
            <Badge size="sm" variant="warning">
              Time looks wrong
            </Badge>
          )}
        </ItemTitle>
        <EventPayload payload={event.payload} />
        <ItemDescription>
          {event.type}
          {user != null && (
            <>
              {" · "}
              <UserMention id={user} />
            </>
          )}
          {corr && ` · ${corr}`}
        </ItemDescription>
      </ItemContent>
      <ItemActions className="py-1 text-[13px]/5 font-medium tabular-nums">
        {clock(event.occurred_at)}
      </ItemActions>
    </Item>
  )
}

// EventPayload renders a { title, fields } shape as text + badges; anything else
// falls back to JSON. React escapes everything — no payload HTML ever runs.
function EventPayload({ payload }: { payload: unknown }) {
  if (payload == null) return null
  const obj = payload as Record<string, unknown>
  const title = typeof obj.title === "string" ? obj.title : null
  const fields =
    obj.fields && typeof obj.fields === "object" && !Array.isArray(obj.fields)
      ? (obj.fields as Record<string, unknown>)
      : null

  if (!title && !fields)
    return (
      <ToolCallData label="Payload">
        {JSON.stringify(payload, null, 2)}
      </ToolCallData>
    )
  return (
    <>
      {title && (
        <span dir="auto" className="text-[15px]/5 font-medium">
          {title}
        </span>
      )}
      {fields && (
        <span className="flex flex-wrap gap-1.5">
          {Object.entries(fields).map(([k, v]) => (
            <Badge key={k} variant="secondary" className="max-w-full">
              <span className="opacity-70">{k}</span>
              <span dir="auto" className="max-w-60 truncate">
                {typeof v === "object" ? JSON.stringify(v) : String(v)}
              </span>
            </Badge>
          ))}
        </span>
      )}
    </>
  )
}
