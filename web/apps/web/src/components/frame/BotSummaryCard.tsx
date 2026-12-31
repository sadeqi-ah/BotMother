import { useState } from "react"
import { HugeiconsIcon } from "@hugeicons/react"

import {
  SummaryCard,
  SummaryCardCaption,
  SummaryCardHeader,
  SummaryCardPicker,
  SummaryCardStatus,
  SummaryCardValue,
} from "@workspace/ui/components/side-cards"

import type { BotSummary } from "@/lib/api"
import { cardCaption, useCardValue } from "@/lib/dashboard"
import { useIconResolver } from "@/lib/icons"
import type { SchemaDashboardCard } from "@/lib/schema"
import { host } from "@/lib/text"
import { BotPicker } from "./BotPicker"

/** The open bot: the first dashboard card of its schema, and the way to others. */
export function BotSummaryCard({
  bot,
  schemaVersion,
  headline,
  folded,
}: {
  bot: BotSummary
  schemaVersion?: string
  headline?: SchemaDashboardCard
  folded?: boolean
}) {
  const [open, setOpen] = useState(false)
  const resolveIcon = useIconResolver([bot.icon])
  const metric = useCardValue(
    bot.id,
    bot.status === "active" ? headline : undefined
  )
  const value = metric.loading ? "…" : (metric.value ?? "—")

  return (
    <>
      <SummaryCard folded={folded}>
        <SummaryCardHeader>
          <SummaryCardStatus
            className="capitalize"
            tone={
              bot.status === "active"
                ? "success"
                : bot.status === "archived"
                  ? "danger"
                  : "warning"
            }
          >
            {bot.status}
          </SummaryCardStatus>
          {schemaVersion && `Schema v${schemaVersion}`}
        </SummaryCardHeader>
        <SummaryCardValue>{value}</SummaryCardValue>
        <SummaryCardCaption>
          {headline ? cardCaption(headline) : host(bot.base_url)}
        </SummaryCardCaption>
        <SummaryCardPicker
          aria-haspopup="dialog"
          media={<HugeiconsIcon icon={resolveIcon(bot.icon)} strokeWidth={2} />}
          // A loading placeholder is no use once the card is folded.
          value={typeof value === "string" ? value : undefined}
          onClick={() => setOpen(true)}
        >
          {bot.name}
        </SummaryCardPicker>
      </SummaryCard>
      <BotPicker open={open} onOpenChange={setOpen} currentId={bot.id} />
    </>
  )
}
