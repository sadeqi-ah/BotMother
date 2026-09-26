import { useState } from "react"
import { useQuery, keepPreviousData } from "@tanstack/react-query"
import { HugeiconsIcon } from "@hugeicons/react"
import {
  Alert02Icon,
  ArrowRight01Icon,
  ArrowLeft01Icon,
  Clock01Icon,
} from "@hugeicons/core-free-icons"

import { Button } from "@workspace/ui/components/button"
import { Badge } from "@workspace/ui/components/badge"
import { Skeleton } from "@workspace/ui/components/skeleton"
import {
  Empty,
  EmptyHeader,
  EmptyTitle,
  EmptyDescription,
} from "@workspace/ui/components/empty"
import { Alert, AlertTitle, AlertDescription } from "@workspace/ui/components/alert"
import { cn } from "@workspace/ui/lib/utils"

import { observability, ApiError, type EventItem } from "@/lib/api"
import type { SchemaEventDecl } from "@/lib/schema"
import { useReveal } from "@/hooks/use-reveal"
import { formatDatetime } from "@/lib/renderers"

interface EventTimelineProps {
  botId: string
  events: SchemaEventDecl[] // declared event types (for the filter)
}

// EventTimeline renders the cursor-paginated event stream for a bot. Payloads
// are rendered as escaped text only (never HTML): a { title, fields } shape is
// laid out nicely; anything else collapses to a <pre> JSON block.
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
  const canPrev = pageIndex > 0
  const canNext = !!nextCursor

  const goNext = () => {
    if (nextCursor) setPageStack((s) => [...s, nextCursor])
  }
  const goPrev = () => setPageStack((s) => (s.length > 1 ? s.slice(0, -1) : s))

  const onFilter = (t: string) => {
    setTypeFilter(t)
    setPageStack([""]) // any filter change resets pagination
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Type filter: All + declared event types only (I4). */}
      {events.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onFilter("")}
            className={cn(
              "cursor-pointer rounded-full border px-3 py-1 text-xs font-medium transition-colors",
              typeFilter === ""
                ? "border-primary bg-primary/10 text-foreground"
                : "border-border text-muted-foreground hover:border-foreground/30 hover:text-foreground"
            )}
          >
            All
          </button>
          {events.map((e) => (
            <button
              key={e.type}
              type="button"
              onClick={() => onFilter(e.type)}
              className={cn(
                "cursor-pointer rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                typeFilter === e.type
                  ? "border-primary bg-primary/10 text-foreground"
                  : "border-border text-muted-foreground hover:border-foreground/30 hover:text-foreground"
              )}
            >
              {e.title || e.type}
            </button>
          ))}
        </div>
      )}

      {isError && (
        <Alert variant="destructive">
          <HugeiconsIcon icon={Alert02Icon} data-icon="inline-start" />
          <AlertTitle>Could not load events</AlertTitle>
          <AlertDescription className="flex items-center justify-between">
            <span>{error instanceof ApiError ? error.message : "Failed to fetch events."}</span>
            <Button variant="outline" size="sm" onClick={() => refetch()}>
              Retry
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {isLoading && (
        <div className="flex flex-col gap-2">
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-20 w-full" />
        </div>
      )}

      {!isLoading && !isError && rows.length === 0 && (
        <Empty className="py-12 border border-dashed border-border rounded-lg">
          <EmptyHeader>
            <EmptyTitle>No events yet</EmptyTitle>
            <EmptyDescription>
              {typeFilter
                ? `No “${typeFilter}” events have been recorded.`
                : "This bot has not reported any events yet."}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}

      {!isLoading && rows.length > 0 && (
        <EventList rows={rows} dim={isFetching} />
      )}

      {(canPrev || canNext) && !isLoading && rows.length > 0 && (
        <div className="flex items-center justify-between">
          <span className="text-xs text-muted-foreground">Page {pageIndex + 1}</span>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={goPrev} disabled={!canPrev || isFetching}>
              <HugeiconsIcon icon={ArrowLeft01Icon} data-icon="inline-start" />
              Previous
            </Button>
            <Button variant="outline" size="sm" onClick={goNext} disabled={!canNext || isFetching}>
              Next
              <HugeiconsIcon icon={ArrowRight01Icon} data-icon="inline-end" />
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}

function EventList({ rows, dim }: { rows: EventItem[]; dim: boolean }) {
  // Re-key on the first row id so the reveal replays on page change.
  const reveal = useReveal<HTMLDivElement>()
  return (
    <div
      ref={reveal}
      key={rows[0]?.id}
      className={cn("t-reveal flex flex-col gap-2", dim && "opacity-60 transition-opacity")}
    >
      {rows.map((e) => (
        <EventRow key={e.id} event={e} />
      ))}
    </div>
  )
}

function EventRow({ event }: { event: EventItem }) {
  return (
    <div className="rounded-md border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Badge variant="outline">{event.type}</Badge>
          {event.time_suspicious && (
            <Badge variant="secondary" className="gap-1">
              <HugeiconsIcon icon={Clock01Icon} className="size-3" />
              time suspicious
            </Badge>
          )}
        </div>
        <span className="text-xs tabular-nums text-muted-foreground">
          {formatDatetime(event.occurred_at)}
        </span>
      </div>
      <EventPayload payload={event.payload} />
      {(event.telegram_user_id != null || event.correlation_id) && (
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {event.telegram_user_id != null && (
            <span>user: <span className="font-mono">{event.telegram_user_id}</span></span>
          )}
          {event.correlation_id && (
            <span>corr: <span className="font-mono">{event.correlation_id}</span></span>
          )}
        </div>
      )}
    </div>
  )
}

// EventPayload renders a { title, fields } shape nicely; anything else falls
// back to collapsed JSON. All values are rendered as escaped text (React
// escapes by default) — no payload HTML is ever executed (M3 renderer lesson).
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
      <div className="mt-2 flex flex-col gap-2">
        {title && <p className="text-sm text-foreground">{title}</p>}
        {fields && (
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
            {Object.entries(fields).map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-muted-foreground">{k}</dt>
                <dd className="font-mono text-foreground">
                  {typeof v === "object" ? JSON.stringify(v) : String(v)}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    )
  }

  return (
    <pre className="mt-2 overflow-x-auto rounded bg-muted/50 p-3 text-xs text-muted-foreground">
      {JSON.stringify(payload, null, 2)}
    </pre>
  )
}
