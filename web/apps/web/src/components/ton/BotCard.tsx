import { useCallback, useRef, useState } from "react"
import { useNavigate } from "react-router-dom"
import { useQuery } from "@tanstack/react-query"
import { HugeiconsIcon } from "@hugeicons/react"
import {
  CheckmarkCircle02Icon,
  PlusSignIcon,
  Search01Icon,
  ServerStack01Icon,
  UnfoldMoreIcon,
} from "@hugeicons/core-free-icons"

import { bots, type BotSummary } from "@/lib/api"
import { resolveIcon } from "@/lib/icons"
import type { SchemaDashboardCard } from "@/lib/schema"
import { cardCaption, useCardValue } from "@/lib/dashboard"
import { SlideMenu } from "./SlideMenu"
import { useDismiss } from "./useDismiss"

const STATUS_DOT: Record<string, string> = {
  active: "var(--ton-ok)",
  paused: "var(--ton-warn)",
  archived: "var(--ton-down)",
}
const STATE_TAG: Record<string, "amber" | "blue" | "red"> = {
  paused: "amber",
  pending: "blue",
  archived: "red",
}
/** The search field only earns its place once the list gets long. */
const SEARCH_THRESHOLD = 7

function host(url: string) {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}

// BotCard is the single place to switch bots (Figma "Bot Overview"): the
// headline is the schema's first dashboard card, the name at the bottom opens
// the switcher sheet. `collapsed` shrinks it to a 60px header while the menu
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
  const wrapRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const close = useCallback(() => setOpen(false), [])
  useDismiss(open, wrapRef, close, triggerRef)

  const metric = useCardValue(bot.id, bot.status === "active" ? headline : undefined)
  const value = metric.loading ? "…" : (metric.value ?? "—")
  const caption = headline ? cardCaption(headline) : host(bot.base_url)

  return (
    <div ref={wrapRef} className="relative">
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
          ref={triggerRef}
          type="button"
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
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

      {open && <SwitcherSheet currentId={bot.id} onDone={close} />}
    </div>
  )
}

function SwitcherSheet({ currentId, onDone }: { currentId: string; onDone: () => void }) {
  const navigate = useNavigate()
  const [q, setQ] = useState("")
  const list = useQuery<BotSummary[]>({ queryKey: ["bots"], queryFn: () => bots.list() })
  const all = list.data ?? []
  const needle = q.trim().toLowerCase()
  const shown = needle
    ? all.filter((b) => b.name.toLowerCase().includes(needle) || b.base_url.toLowerCase().includes(needle))
    : all

  const go = (to: string) => {
    onDone()
    navigate(to)
  }

  return (
    <div className="ton-sheet top-full mt-2 py-4" role="dialog" aria-label="Switch bot">
      <div className="px-[18px] pb-3">
        <div className="text-base font-semibold">Switch bot</div>
        <div className="text-xs text-[var(--ton-text-2)]">
          {list.isLoading ? "Loading…" : `${all.length} bot${all.length === 1 ? "" : "s"}`}
        </div>
      </div>

      {all.length > SEARCH_THRESHOLD && (
        <div className="px-3.5 pb-2">
          <label className="ton-search">
            <HugeiconsIcon icon={Search01Icon} className="size-[18px] shrink-0" />
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search bots"
              aria-label="Search bots"
            />
          </label>
        </div>
      )}

      <div className="ton-scroll max-h-[360px] overflow-y-auto">
        {shown.length === 0 && !list.isLoading ? (
          <div className="px-[18px] py-6 text-center text-sm text-[var(--ton-text-2)]">No bots match “{q}”.</div>
        ) : (
          <SlideMenu
            ariaLabel="Bots"
            activeKey={currentId}
            items={shown.map((b) => ({
              key: b.id,
              label: (
                <span className="flex items-center gap-1.5">
                  <span className="truncate">{b.name}</span>
                  {STATE_TAG[b.status] && (
                    <span className="ton-tag capitalize" data-tone={STATE_TAG[b.status]}>
                      {b.status}
                    </span>
                  )}
                </span>
              ),
              description: host(b.base_url),
              leading: (
                <span
                  className="ton-avatar"
                  data-tone={b.id === currentId ? "blue" : "slate"}
                  style={{ opacity: b.status === "active" ? 1 : 0.6 }}
                >
                  <HugeiconsIcon icon={resolveIcon(b.icon)} className="size-5" />
                </span>
              ),
              trailing:
                b.id === currentId ? (
                  <HugeiconsIcon icon={CheckmarkCircle02Icon} className="size-[22px] text-[var(--ton-sky)]" />
                ) : undefined,
              onSelect: () => (b.id === currentId ? onDone() : go(`/bots/${b.id}`)),
            }))}
          />
        )}
      </div>

      <div className="mx-0 my-1 h-px bg-[var(--ton-divider)]" />
      <SlideMenu
        ariaLabel="Bot actions"
        items={[
          { key: "connect", label: "Connect a bot", icon: PlusSignIcon, tone: "accent", onSelect: () => go("/connect") },
          {
            key: "fleet",
            label: "Fleet overview",
            icon: ServerStack01Icon,
            trailing: `${all.length} bots`,
            onSelect: () => go("/fleet"),
          },
        ]}
      />
    </div>
  )
}
