import { Skeleton } from "@workspace/ui/components/skeleton"
import {
  Stat,
  StatChange,
  StatDescription,
  StatLabel,
  StatValue,
} from "@workspace/ui/components/stat"

import { cardCaption, useCardValue } from "@/lib/dashboard"
import type { SchemaDashboardCard } from "@/lib/schema"

/** A change against the time before, such as +12%. Nothing without one. */
export function Change({ delta }: { delta?: number }) {
  if (delta == null || !Number.isFinite(delta)) return null
  const pct = Math.round(delta * 1000) / 10
  return (
    <StatChange tone={pct > 0 ? "good" : pct < 0 ? "bad" : "neutral"}>
      {pct > 0 ? "+" : pct < 0 ? "−" : ""}
      {Math.abs(pct)}%
    </StatChange>
  )
}

// The first card is the headline of the bot, so this shows the rest.
export function DashboardCards({
  botId,
  cards,
}: {
  botId: string
  cards: SchemaDashboardCard[]
}) {
  const shown = cards.slice(1)
  if (shown.length === 0) return null
  return (
    <div className="grid grid-cols-2 gap-2 @min-[40rem]/side-cards:grid-cols-3 @min-[60rem]/side-cards:gap-4">
      {shown.map((card, i) => (
        <DashboardStat key={i} botId={botId} card={card} />
      ))}
    </div>
  )
}

function DashboardStat({
  botId,
  card,
}: {
  botId: string
  card: SchemaDashboardCard
}) {
  const v = useCardValue(botId, card)
  return (
    <Stat>
      <StatLabel title={card.title}>{cardCaption(card)}</StatLabel>
      <StatValue>
        {v.loading ? (
          <Skeleton variant="text" className="w-20" />
        ) : (
          (v.value ?? <span className="text-muted-foreground">—</span>)
        )}
      </StatValue>
      {v.delta != null && (
        <StatDescription>
          <Change delta={v.delta} /> vs {card.window_days ?? 30} days before
        </StatDescription>
      )}
    </Stat>
  )
}
