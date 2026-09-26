import { useState } from "react"
import { Link } from "react-router-dom"
import { useQuery } from "@tanstack/react-query"
import { HugeiconsIcon } from "@hugeicons/react"
import {
  Alert02Icon,
  ArrowLeft02Icon,
  ArrowDown01Icon,
  ArrowRight01Icon,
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

import { observability, ApiError, type FleetBot } from "@/lib/api"
import { useReveal } from "@/hooks/use-reveal"
import { formatRelativeTime } from "@/lib/renderers"

// health → badge variant + dot color. `unknown` is neutral, never green.
function healthColor(h: FleetBot["health"]): string {
  switch (h) {
    case "ok":
      return "bg-emerald-500"
    case "degraded":
      return "bg-amber-500"
    case "down":
      return "bg-destructive"
    default:
      return "bg-muted-foreground/40"
  }
}

function statusVariant(status: string): "secondary" | "outline" | "destructive" {
  if (status === "active") return "secondary"
  if (status === "archived") return "destructive"
  return "outline"
}

// Fleet is the tenant-wide node/health overview. Deep-linkable at /fleet and
// reload-safe (it reads its own query). Health strings come from the 4.5 poll;
// they are never fabricated (a failed probe reads `down`/`unknown`).
export function Fleet() {
  const q = useQuery({
    queryKey: ["fleet"],
    queryFn: () => observability.fleet(),
  })

  const bots = q.data?.bots ?? []

  return (
    <div className="mx-auto flex min-h-svh max-w-5xl flex-col gap-6 p-6">
      <header className="flex items-center gap-3 border-b border-border pb-4">
        <Link to="/">
          <Button variant="ghost" size="sm">
            <HugeiconsIcon icon={ArrowLeft02Icon} data-icon="inline-start" />
            Bots
          </Button>
        </Link>
        <h1 className="text-lg font-semibold">Fleet</h1>
      </header>

      {q.isError && (
        <Alert variant="destructive">
          <HugeiconsIcon icon={Alert02Icon} data-icon="inline-start" />
          <AlertTitle>Could not load fleet</AlertTitle>
          <AlertDescription className="flex items-center justify-between">
            <span>{q.error instanceof ApiError ? q.error.message : "Failed to fetch fleet."}</span>
            <Button variant="outline" size="sm" onClick={() => q.refetch()}>
              Retry
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {q.isLoading && (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
        </div>
      )}

      {!q.isLoading && !q.isError && bots.length === 0 && (
        <Empty className="py-12 border border-dashed border-border rounded-lg">
          <EmptyHeader>
            <EmptyTitle>No bots</EmptyTitle>
            <EmptyDescription>Connect a bot to see it in the fleet.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}

      {!q.isLoading && bots.length > 0 && <FleetList bots={bots} />}
    </div>
  )
}

function FleetList({ bots }: { bots: FleetBot[] }) {
  const reveal = useReveal<HTMLDivElement>()
  return (
    <div ref={reveal} className="t-reveal flex flex-col gap-3">
      {bots.map((b) => (
        <FleetRow key={b.id} bot={b} />
      ))}
    </div>
  )
}

function FleetRow({ bot }: { bot: FleetBot }) {
  const [open, setOpen] = useState(false)
  const nodes = bot.nodes ?? []
  const hasNodes = nodes.length > 0

  return (
    <div className="rounded-md border border-border bg-card">
      <button
        type="button"
        onClick={() => hasNodes && setOpen((o) => !o)}
        className={cn(
          "flex w-full items-center justify-between gap-3 p-4 text-left",
          hasNodes && "cursor-pointer hover:bg-muted/40 transition-colors"
        )}
      >
        <div className="flex items-center gap-3">
          {hasNodes ? (
            <HugeiconsIcon
              icon={open ? ArrowDown01Icon : ArrowRight01Icon}
              className="size-4 text-muted-foreground"
            />
          ) : (
            <span className="size-4" />
          )}
          <Link
            to={`/bots/${bot.id}`}
            onClick={(e) => e.stopPropagation()}
            className="font-medium text-foreground hover:underline"
          >
            {bot.name}
          </Link>
          <Badge variant={statusVariant(bot.status)}>{bot.status}</Badge>
        </div>

        <div className="flex items-center gap-4 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <span className={cn("size-2 rounded-full", healthColor(bot.health))} />
            {bot.health}
          </span>
          <span>
            {nodes.length} node{nodes.length === 1 ? "" : "s"}
          </span>
          {bot.stale_nodes > 0 && (
            <Badge variant="destructive">{bot.stale_nodes} stale</Badge>
          )}
        </div>
      </button>

      {open && hasNodes && (
        <div className="t-fade overflow-x-auto border-t border-border">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border bg-muted/40 text-xs font-medium text-muted-foreground">
              <tr>
                <th className="px-4 py-2">Node</th>
                <th className="px-4 py-2">Role</th>
                <th className="px-4 py-2">Region</th>
                <th className="px-4 py-2 text-right">Jobs / Cap</th>
                <th className="px-4 py-2">Version</th>
                <th className="px-4 py-2">Last seen</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/40">
              {nodes.map((n) => (
                <tr key={n.node_id} className={cn(n.stale && "opacity-70")}>
                  <td className="px-4 py-2 font-mono text-xs">{n.node_id}</td>
                  <td className="px-4 py-2">{n.role}</td>
                  <td className="px-4 py-2">{n.region}</td>
                  <td className="px-4 py-2 text-right tabular-nums">
                    {n.active_jobs} / {n.capacity}
                  </td>
                  <td className="px-4 py-2 font-mono text-xs">{n.version}</td>
                  <td className="px-4 py-2">
                    <span className="flex items-center gap-2 text-xs tabular-nums text-muted-foreground">
                      {formatRelativeTime(n.last_seen_at)}
                      {n.stale && <Badge variant="destructive">stale</Badge>}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
