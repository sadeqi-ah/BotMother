import React from "react"
import { HugeiconsIcon } from "@hugeicons/react"
import { CheckmarkCircle02Icon, Copy01Icon } from "@hugeicons/core-free-icons"

import { toast } from "sonner"

import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import { Progress } from "@workspace/ui/components/progress"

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

export function CellRenderer({
  render = "text",
  value,
}: CellRendererProps): React.ReactNode {
  // Missing or nil value renders em-dash (0 and false must remain visible).
  if (value === null || value === undefined || value === "") {
    return <span className="text-muted-foreground">—</span>
  }

  switch (render) {
    case "text":
      return <span dir="auto">{String(value)}</span>

    case "badge": {
      const str = String(value)
      return <Badge variant={djb2BadgeVariant(str)}>{str}</Badge>
    }

    case "percent": {
      const { display, pct } = formatPercent(value)
      return (
        <span className="flex items-center gap-2 tabular-nums">
          <Progress
            aria-label={display}
            value={pct}
            max={100}
            className="w-16"
          />
          {display}
        </span>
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
      return <span className="tabular-nums">{formatMoney(value)}</span>

    case "bool":
      if (value) {
        return (
          <HugeiconsIcon
            icon={CheckmarkCircle02Icon}
            strokeWidth={2}
            role="img"
            aria-label="Yes"
            className="size-5 text-success"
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
          toast("Copied user ID", { description: idStr })
        }
      }
      return (
        <UserHoverCard id={idStr}>
          <Button
            type="button"
            size="xs"
            variant="secondary"
            title="Click to copy"
            onClick={onCopy}
          >
            {idStr}
            <HugeiconsIcon icon={Copy01Icon} strokeWidth={2} />
          </Button>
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
            className="break-all text-link underline-offset-2 hover:underline"
          >
            {str}
          </a>
        )
      }
      return <span>{str}</span>
    }

    default:
      // Unknown renderer: fall back to text.
      return <span dir="auto">{String(value)}</span>
  }
}
