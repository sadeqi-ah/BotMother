import { useQuery } from "@tanstack/react-query"

import { Skeleton } from "@workspace/ui/components/skeleton"
import { Alert, AlertTitle, AlertDescription } from "@workspace/ui/components/alert"
import {
  Empty,
  EmptyHeader,
  EmptyTitle,
  EmptyDescription,
} from "@workspace/ui/components/empty"
import { Badge } from "@workspace/ui/components/badge"

import { bots, ApiError, type AuditEntry } from "@/lib/api"

// actionTone maps an audit action to a badge variant so writes stand out.
function actionTone(action: string): "default" | "secondary" | "destructive" | "outline" {
  if (action.endsWith(".delete") || action.endsWith(".remove") || action.includes("deactivate"))
    return "destructive"
  if (action.startsWith("resource.") || action.startsWith("action.")) return "default"
  if (action.startsWith("config.") || action.startsWith("member.")) return "secondary"
  return "outline"
}

interface AuditTableProps {
  entries: AuditEntry[] | undefined
  isLoading: boolean
  error: unknown
  emptyText: string
  // Optional lookups: when given, the table adds a Bot / Actor column.
  botNames?: Map<string, string>
  actorNames?: Map<string, string>
}

// AuditTable renders an audit trail. Shared by the per-bot panel and the
// tenant-wide /audit page so both read the same way.
export function AuditTable({ entries, isLoading, error, emptyText, botNames, actorNames }: AuditTableProps) {
  if (isLoading) {
    return (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
      </div>
    )
  }

  if (error) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Could not load audit log</AlertTitle>
        <AlertDescription>
          {error instanceof ApiError ? error.message : "Please try again."}
        </AlertDescription>
      </Alert>
    )
  }

  const rows = entries ?? []
  if (rows.length === 0) {
    return (
      <Empty className="py-12 border border-dashed border-border rounded-lg">
        <EmptyHeader>
          <EmptyTitle>No audit entries</EmptyTitle>
          <EmptyDescription>{emptyText}</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }

  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <table className="w-full text-left text-sm">
        <thead className="bg-muted/40 text-xs uppercase text-muted-foreground">
          <tr>
            <th className="px-4 py-3 whitespace-nowrap">When</th>
            <th className="px-4 py-3">Action</th>
            {botNames && <th className="px-4 py-3">Bot</th>}
            {actorNames && <th className="px-4 py-3">Actor</th>}
            <th className="px-4 py-3">Target</th>
            <th className="px-4 py-3">Request</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.map((e) => (
            <tr key={e.id} className="t-fade align-top">
              <td className="px-4 py-3 whitespace-nowrap text-muted-foreground">
                {new Date(e.created_at).toLocaleString()}
              </td>
              <td className="px-4 py-3">
                <Badge variant={actionTone(e.action)}>{e.action}</Badge>
              </td>
              {botNames && (
                <td className="px-4 py-3 whitespace-nowrap">
                  {e.bot_id ? (botNames.get(e.bot_id) ?? <span className="text-muted-foreground">deleted bot</span>) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </td>
              )}
              {actorNames && (
                <td className="px-4 py-3 whitespace-nowrap">
                  {e.actor_user_id
                    ? (actorNames.get(e.actor_user_id) ?? <span className="text-muted-foreground">former member</span>)
                    : <span className="text-muted-foreground">system</span>}
                </td>
              )}
              <td className="px-4 py-3 whitespace-nowrap">
                {(e.action.startsWith("member.") || e.action.startsWith("user.")) && actorNames?.get(e.target) ? (
                  actorNames.get(e.target)
                ) : (
                  <span className="font-mono text-xs">{e.target}</span>
                )}
              </td>
              <td className="px-4 py-3">
                {e.request != null && (
                  <code className="block max-w-md truncate text-xs text-muted-foreground">
                    {JSON.stringify(e.request)}
                  </code>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// AuditPanel shows one bot's audit trail (writes, actions, config changes).
// Read-only; tenant+bot scoped by the panel.
export function AuditPanel({ botId }: { botId: string }) {
  const { data, isLoading, error } = useQuery({
    queryKey: ["audit", botId],
    queryFn: () => bots.audit(botId, 200),
  })
  return (
    <AuditTable
      entries={data?.entries}
      isLoading={isLoading}
      error={error}
      emptyText="Actions, writes, and config changes for this bot will appear here."
    />
  )
}
