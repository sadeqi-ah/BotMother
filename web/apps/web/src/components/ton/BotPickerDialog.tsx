import { useState } from "react"
import { useNavigate } from "react-router-dom"
import { useQuery } from "@tanstack/react-query"
import { HugeiconsIcon } from "@hugeicons/react"
import { Cancel01Icon, PlusSignIcon, Search01Icon, ServerStack01Icon } from "@hugeicons/core-free-icons"

import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@workspace/ui/components/dialog"

import { bots, type BotSummary } from "@/lib/api"
import { useCanWrite } from "@/lib/auth"
import { useIconResolver } from "@/lib/icons"
import { TonButton } from "./ui"

/** Search only earns its place once the grid scrolls. */
const SEARCH_THRESHOLD = 9

function host(url: string) {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}

// Bot switcher (Figma "Dialog · Switch bot", modelled on the TON wallet
// picker): Fleet shortcut top-left, count in the middle, close top-right;
// status tabs; a grid of mini bot cards; one full-width "Connect a bot".
export function BotPickerDialog({
  open,
  onOpenChange,
  currentId,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  currentId: string
}) {
  const navigate = useNavigate()
  const canWrite = useCanWrite()
  const [tab, setTab] = useState("all")
  const [q, setQ] = useState("")
  const list = useQuery<BotSummary[]>({ queryKey: ["bots"], queryFn: () => bots.list(), enabled: open })

  const all = list.data ?? []
  const resolveIcon = useIconResolver(all.map((b) => b.icon))
  const statuses = [...new Set(all.map((b) => b.status))]
  const nActive = all.filter((b) => b.status === "active").length
  const needle = q.trim().toLowerCase()
  const shown = all.filter(
    (b) =>
      (tab === "all" || b.status === tab) &&
      (!needle || b.name.toLowerCase().includes(needle) || b.base_url.toLowerCase().includes(needle))
  )

  const go = (to: string) => {
    onOpenChange(false)
    navigate(to)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent showCloseButton={false} className="ton-picker">
        <div className="ton-picker__head">
          <button type="button" className="ton-iconbtn" onClick={() => go("/fleet")} title="Fleet overview" aria-label="Fleet overview">
            <HugeiconsIcon icon={ServerStack01Icon} />
          </button>
          <div className="min-w-0 text-center">
            <DialogTitle className="!text-[17px]">
              {list.isLoading ? "Bots" : `${all.length} bot${all.length === 1 ? "" : "s"}`}
            </DialogTitle>
            <DialogDescription className="!text-xs">{list.isLoading ? "Loading…" : `${nActive} active`}</DialogDescription>
          </div>
          <DialogClose className="ton-iconbtn" aria-label="Close">
            <HugeiconsIcon icon={Cancel01Icon} />
          </DialogClose>
        </div>

        {statuses.length > 1 && (
          <div className="ton-tabs" role="tablist" aria-label="Filter by status">
            {["all", ...statuses].map((s) => (
              <button
                key={s}
                type="button"
                role="tab"
                aria-selected={tab === s}
                onClick={() => setTab(s)}
                className="ton-tab capitalize"
              >
                {s}
              </button>
            ))}
          </div>
        )}

        {all.length > SEARCH_THRESHOLD && (
          <label className="ton-search">
            <HugeiconsIcon icon={Search01Icon} className="size-[18px] shrink-0" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search bots" aria-label="Search bots" />
          </label>
        )}

        <div className="ton-tiles ton-scroll">
          {shown.map((b) => (
            <button
              key={b.id}
              type="button"
              className="ton-tile"
              aria-current={b.id === currentId}
              onClick={() => (b.id === currentId ? onOpenChange(false) : go(`/bots/${b.id}`))}
            >
              <span className="ton-tile__card" data-tone={b.status === "active" ? undefined : "muted"}>
                <HugeiconsIcon icon={resolveIcon(b.icon)} className="size-7" />
                <span className="max-w-[90%] truncate text-[10px] text-white/80">
                  {b.status === "active" ? host(b.base_url) : b.status}
                </span>
              </span>
              <span className="ton-tile__name">{b.name}</span>
            </button>
          ))}
          {!list.isLoading && shown.length === 0 && (
            <p className="col-span-3 py-10 text-center text-sm text-[var(--ton-text-2)]">
              {needle ? `No bots match “${q}”.` : "No bots here."}
            </p>
          )}
        </div>

        {canWrite && (
          <TonButton tone="primary" size="l" icon={PlusSignIcon} className="w-full" onClick={() => go("/connect")}>
            Connect a bot
          </TonButton>
        )}
      </DialogContent>
    </Dialog>
  )
}
