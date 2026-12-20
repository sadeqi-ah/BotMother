import { HugeiconsIcon } from "@hugeicons/react"
import { Activity01Icon, ChartUpIcon } from "@hugeicons/core-free-icons"

import { Skeleton } from "@workspace/ui/components/skeleton"

import type { SchemaDashboardCard } from "@/lib/schema"
import { cardCaption, useCardValue } from "@/lib/dashboard"
import { useReveal } from "@/hooks/use-reveal"

export function DeltaTag({ delta }: { delta?: number }) {
  if (delta == null || !Number.isFinite(delta)) return null
  const pct = Math.round(delta * 1000) / 10
  const tone = pct > 0 ? "green" : pct < 0 ? "red" : "blue"
  return (
    <span className="ton-tag" data-tone={tone}>
      {pct > 0 ? "+" : ""}
      {pct}%
    </span>
  )
}

// KPI tiles. The first card is promoted to the bot card's headline, so the
// grid renders the rest (`skipFirst`).
export function DashboardCards({
  botId,
  cards,
  skipFirst = false,
}: {
  botId: string
  cards: SchemaDashboardCard[]
  skipFirst?: boolean
}) {
  const reveal = useReveal<HTMLDivElement>()
  const shown = skipFirst ? cards.slice(1) : cards
  if (shown.length === 0) return null
  return (
    <div ref={reveal} className="t-reveal grid grid-cols-2 gap-3 xl:grid-cols-4">
      {shown.map((card, i) => (
        <KpiTile key={i} botId={botId} card={card} />
      ))}
    </div>
  )
}

function KpiTile({ botId, card }: { botId: string; card: SchemaDashboardCard }) {
  const v = useCardValue(botId, card)
  return (
    <div className="ton-card flex flex-col gap-3.5 p-3.5">
      <div className="flex items-start justify-between">
        <span className="flex size-9 items-center justify-center rounded-full bg-[var(--ton-blue-wash)] text-[var(--ton-sky)]">
          <HugeiconsIcon icon={card.source === "events" ? ChartUpIcon : Activity01Icon} className="size-5" />
        </span>
        <DeltaTag delta={v.delta} />
      </div>
      <div className="min-w-0">
        {v.loading ? (
          <Skeleton className="h-8 w-20 bg-[var(--ton-hover)]" />
        ) : (
          <div className="t-pop truncate text-[26px] leading-8 font-semibold tabular-nums">
            {v.value ?? <span className="text-[var(--ton-text-3)]">—</span>}
          </div>
        )}
        <div className="mt-0.5 truncate text-xs text-[var(--ton-text-2)]">{cardCaption(card)}</div>
      </div>
    </div>
  )
}
