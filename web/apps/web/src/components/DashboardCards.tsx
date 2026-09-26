import { useQuery } from "@tanstack/react-query"

import { Card, CardHeader, CardTitle, CardContent } from "@workspace/ui/components/card"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { cn } from "@workspace/ui/lib/utils"

import { observability, bots } from "@/lib/api"
import type { SchemaDashboardCard } from "@/lib/schema"
import { CellRenderer } from "@/components/renderers/CellRenderer"
import { getDottedValue } from "@/lib/renderers"
import { useReveal } from "@/hooks/use-reveal"

interface DashboardCardsProps {
  botId: string
  cards: SchemaDashboardCard[]
}

// DashboardCards renders schema.dashboard[] above the resource tabs. Two shapes
// only (already structurally validated): an `events` counter summed from the
// rollups endpoint over window_days, and a `resource` value read through the M3
// proxy path with a dotted field_path and the declared render. No card = no
// section (never fabricated). A failed card shows a neutral em-dash, no toast
// (M3 lesson: a failed probe is a neutral result, not an error).
export function DashboardCards({ botId, cards }: DashboardCardsProps) {
  const reveal = useReveal<HTMLDivElement>()
  if (cards.length === 0) return null
  return (
    <div
      ref={reveal}
      className="t-reveal grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3"
    >
      {cards.map((card, i) =>
        card.source === "events" ? (
          <EventsCard key={i} botId={botId} card={card} />
        ) : card.source === "resource" ? (
          <ResourceCard key={i} botId={botId} card={card} />
        ) : null
      )}
    </div>
  )
}

function CardShell({
  title,
  loading,
  children,
}: {
  title: string
  loading?: boolean
  children: React.ReactNode
}) {
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
          {title}
        </CardTitle>
      </CardHeader>
      <CardContent>
        {loading ? (
          <Skeleton className="h-9 w-24" />
        ) : (
          <div className="t-pop text-3xl font-semibold tabular-nums text-foreground">
            {children}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

const neutral = <span className="text-muted-foreground">—</span>

function EventsCard({ botId, card }: { botId: string; card: SchemaDashboardCard }) {
  const windowDays = card.window_days ?? 30
  const q = useQuery({
    queryKey: ["dashboard-events", botId, card.event_type, windowDays],
    queryFn: () => observability.rollups(botId, windowDays),
  })
  // Sum rollups for the card's event_type over the window (client-side: the
  // endpoint returns per-day rows for all types).
  const total = (q.data?.rollups ?? [])
    .filter((r) => !card.event_type || r.type === card.event_type)
    .reduce((acc, r) => acc + r.count, 0)

  return (
    <CardShell title={card.title} loading={q.isLoading}>
      {q.isError ? neutral : total.toLocaleString()}
    </CardShell>
  )
}

function ResourceCard({ botId, card }: { botId: string; card: SchemaDashboardCard }) {
  const q = useQuery({
    queryKey: ["dashboard-resource", botId, card.resource_id],
    queryFn: () => bots.getResource(botId, card.resource_id!),
    enabled: !!card.resource_id,
  })
  const value = card.field_path ? getDottedValue(q.data, card.field_path) : undefined

  return (
    <CardShell title={card.title} loading={q.isLoading}>
      {q.isError || value == null ? (
        neutral
      ) : (
        <span className={cn(card.render === "text" && "text-xl")}>
          <CellRenderer render={card.render} value={value} />
        </span>
      )}
    </CardShell>
  )
}
