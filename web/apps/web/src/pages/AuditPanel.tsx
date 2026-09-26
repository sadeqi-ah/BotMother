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

import { bots, ApiError } from "@/lib/api"

// actionTone maps an audit action to a badge variant so writes stand out.
function actionTone(action: string): "default" | "secondary" | "destructive" | "outline" {
  if (action.endsWith(".delete") || action.includes("deactivate")) return "destructive"
  if (action.startsWith("resource.") || action.startsWith("action.")) return "default"
  if (action.startsWith("config.")) return "secondary"
  return "outline"
}

// AuditPanel shows one bot's audit trail (writes, actions, config changes).
// Read-only; tenant+bot scoped by the panel.
export function AuditPanel({ botId }: { botId: string }) {
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["audit", botId],
    queryFn: () => bots.audit(botId, 200),
  })

  if (isLoading) {
    return (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
      </div>
    )
  }

  if (isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Could not load audit log</AlertTitle>
        <AlertDescription>
          {error instanceof ApiError ? error.message : "Please try again."}
        </AlertDescription>
      </Alert>
    )
  }

  const entries = data?.entries ?? []
  if (entries.length === 0) {
    return (
      <Empty className="py-12 border border-dashed border-border rounded-lg">
        <EmptyHeader>
          <EmptyTitle>No audit entries</EmptyTitle>
          <EmptyDescription>
            Actions, writes, and config changes for this bot will appear here.
          </EmptyDescription>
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
            <th className="px-4 py-3">Target</th>
            <th className="px-4 py-3">Request</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {entries.map((e) => (
            <tr key={e.id} className="align-top">
              <td className="px-4 py-3 whitespace-nowrap text-muted-foreground">
                {new Date(e.created_at).toLocaleString()}
              </td>
              <td className="px-4 py-3">
                <Badge variant={actionTone(e.action)}>{e.action}</Badge>
              </td>
              <td className="px-4 py-3 whitespace-nowrap">{e.target}</td>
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
