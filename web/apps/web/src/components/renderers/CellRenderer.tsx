import React from "react"
import { HugeiconsIcon } from "@hugeicons/react"
import { CheckmarkCircle02Icon, Copy01Icon } from "@hugeicons/core-free-icons"

import { Badge } from "@workspace/ui/components/badge"
import { toast } from "@workspace/ui/components/toast"

import {
  formatBytes,
  formatDuration,
  formatDatetime,
  formatRelativeTime,
  formatMoney,
  formatPercent,
  djb2BadgeVariant,
} from "@/lib/renderers"

import { UserHoverCard } from "@/components/UserHoverCard"

export interface CellRendererProps {
  render?: string
  value: unknown
}

export function CellRenderer({ render = "text", value }: CellRendererProps): React.ReactNode {
  // Missing or nil value renders em-dash (0 and false must remain visible).
  if (value === null || value === undefined || value === "") {
    return <span className="text-muted-foreground">—</span>
  }

  switch (render) {
    case "text":
      return <span>{String(value)}</span>

    case "badge": {
      const str = String(value)
      return <Badge variant={djb2BadgeVariant(str)}>{str}</Badge>
    }

    case "percent": {
      const { display, pct } = formatPercent(value)
      return (
        <div className="flex items-center gap-2">
          <div className="h-1.5 w-16 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full bg-primary transition-all duration-300"
              style={{ width: `${pct}%` }}
            />
          </div>
          <span className="text-xs tabular-nums text-muted-foreground">{display}</span>
        </div>
      )
    }

    case "bytes":
      return <span className="tabular-nums">{formatBytes(value)}</span>

    case "duration_ms":
      return <span className="tabular-nums">{formatDuration(value)}</span>

    case "datetime":
      return <span className="tabular-nums">{formatDatetime(value)}</span>

    case "relative_time":
      return <span className="tabular-nums">{formatRelativeTime(value)}</span>

    case "money":
      return <span className="tabular-nums font-mono">{formatMoney(value)}</span>

    case "bool":
      if (value) {
        return (
          <HugeiconsIcon
            icon={CheckmarkCircle02Icon}
            className="size-4 text-primary"
            data-icon="inline-start"
          />
        )
      }
      return <span className="text-muted-foreground">—</span>

    case "user_id": {
      const idStr = String(value)
      const onCopy = (e: React.MouseEvent) => {
        e.stopPropagation()
        if (navigator?.clipboard?.writeText) {
          navigator.clipboard.writeText(idStr)
          toast.add({
            title: "Copied user ID",
            description: idStr,
          })
        }
      }
      return (
        <UserHoverCard id={idStr}>
        <button
          type="button"
          onClick={onCopy}
          className="inline-flex items-center gap-1.5 rounded bg-muted/60 px-2 py-0.5 font-mono text-xs hover:bg-muted transition-colors cursor-pointer"
          title="Click to copy"
        >
          <span>{idStr}</span>
          <HugeiconsIcon icon={Copy01Icon} className="size-3 text-muted-foreground" />
        </button>
        </UserHoverCard>
      )
    }

    case "link": {
      const str = String(value)
      if (/^https?:\/\//i.test(str)) {
        return (
          <a
            href={str}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="text-primary underline underline-offset-4 hover:opacity-80 break-all text-xs"
          >
            {str}
          </a>
        )
      }
      return <span>{str}</span>
    }

    default:
      // Unknown renderer: fall back to text.
      return <span>{String(value)}</span>
  }
}
