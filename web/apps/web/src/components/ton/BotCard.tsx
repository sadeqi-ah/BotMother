import { useState } from "react"
import { HugeiconsIcon } from "@hugeicons/react"
import { UnfoldMoreIcon } from "@hugeicons/core-free-icons"

import type { BotSummary } from "@/lib/api"
import { useIconResolver } from "@/lib/icons"
import type { SchemaDashboardCard } from "@/lib/schema"
import { cardCaption, useCardValue } from "@/lib/dashboard"
import { BotPickerDialog } from "./BotPickerDialog"

const STATUS_DOT: Record<string, string> = {
  active: "var(--ton-ok)",
  paused: "var(--ton-warn)",
  archived: "var(--ton-down)",
}

function host(url: string) {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}

// BotCard is the single place to switch bots (Figma "Bot Overview"): the
// headline is the schema's first dashboard card, the name at the bottom opens
// the bot picker dialog. `collapsed` shrinks it to a 60px header while the menu
// below is scrolled.
export function BotCard({
  bot,
  schemaVersion,
  headline,
  collapsed,
}: {
  bot: BotSummary
  schemaVersion?: string
  headline?: SchemaDashboardCard
  collapsed: boolean
}) {
  const [open, setOpen] = useState(false)
  const resolveIcon = useIconResolver([bot.icon])

  const metric = useCardValue(bot.id, bot.status === "active" ? headline : undefined)
  const value = metric.loading ? "…" : (metric.value ?? "—")
  const caption = headline ? cardCaption(headline) : host(bot.base_url)

  return (
    <div className="relative">
      <div className="ton-botcard" data-collapsed={collapsed}>
        <div className="ton-botcard__body">
          <div>
            <div className="flex items-center justify-between px-4 pt-4">
              <span className="ton-chip capitalize">
                <span
                  className="size-1.5 rounded-full"
                  style={{ background: STATUS_DOT[bot.status] ?? "#fff" }}
                />
                {bot.status}
              </span>
              {schemaVersion && <span className="text-xs text-white/75">schema v{schemaVersion}</span>}
            </div>
            <div className="flex flex-col items-center px-4 pt-5 pb-3 text-center">
              <div className="t-pop max-w-full truncate text-[46px] leading-[52px] font-bold tabular-nums">
                {value}
              </div>
              <div className="text-sm text-white/80">{caption}</div>
            </div>
          </div>
        </div>

        <button
          type="button"
          aria-haspopup="dialog"
          onClick={() => setOpen(true)}
          className={
            collapsed
              ? "flex w-full items-center gap-2.5 px-3 py-2.5 text-left outline-none focus-visible:bg-white/10"
              : "mx-auto flex items-center gap-1 px-4 pt-1 pb-4 text-[15px] font-semibold outline-none focus-visible:underline"
          }
          style={collapsed ? undefined : { width: "100%", justifyContent: "center" }}
        >
          {collapsed && (
            <span className="ton-avatar" data-tone="glass" style={{ width: 36, height: 36 }}>
              <HugeiconsIcon icon={resolveIcon(bot.icon)} className="size-[18px]" />
            </span>
          )}
          <span className={collapsed ? "min-w-0 flex-1" : "truncate"}>
            <span className="block truncate text-[15px] font-semibold">{bot.name}</span>
            {collapsed && (
              <span className="block truncate text-xs font-normal text-white/80">
                {value} {headline ? headline.title.toLowerCase() : caption}
              </span>
            )}
          </span>
          <HugeiconsIcon icon={UnfoldMoreIcon} className="ton-unfold size-4 shrink-0" />
        </button>
      </div>

      <BotPickerDialog open={open} onOpenChange={setOpen} currentId={bot.id} />
    </div>
  )
}
