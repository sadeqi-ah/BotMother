import { useQuery } from "@tanstack/react-query"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@workspace/ui/components/dialog"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { Alert, AlertTitle, AlertDescription } from "@workspace/ui/components/alert"
import { Separator } from "@workspace/ui/components/separator"

import { bots, ApiError } from "@/lib/api"
import type { SchemaResource } from "@/lib/schema"
import { CellRenderer } from "@/components/renderers/CellRenderer"
import { getDottedValue } from "@/lib/renderers"

interface ResourceDetailProps {
  botId: string
  resource: SchemaResource
  rowId: string | null
  open: boolean
  onClose: () => void
}

export function ResourceDetail({
  botId,
  resource,
  rowId,
  open,
  onClose,
}: ResourceDetailProps) {
  const query = useQuery({
    queryKey: ["resource-detail", botId, resource.id, rowId],
    queryFn: () => {
      if (!rowId) return null
      return bots.getResourceDetail(botId, resource.id, rowId)
    },
    enabled: open && !!rowId && !!resource.detail,
  })

  // Map known column paths to their declared renderers
  const rendererByPath = new Map<string, string>()
  for (const c of resource.columns) {
    rendererByPath.set(c.path, c.render)
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {resource.title} Detail
          </DialogTitle>
          <DialogDescription className="font-mono text-xs text-muted-foreground">
            {rowId}
          </DialogDescription>
        </DialogHeader>

        <Separator className="my-2" />

        {query.isLoading && (
          <div className="flex flex-col gap-3 py-2">
            <Skeleton className="h-6 w-full" />
            <Skeleton className="h-6 w-3/4" />
            <Skeleton className="h-6 w-5/6" />
            <Skeleton className="h-6 w-2/3" />
          </div>
        )}

        {query.isError && (
          <Alert variant="destructive">
            <AlertTitle>Could not load details</AlertTitle>
            <AlertDescription>
              {query.error instanceof ApiError ? query.error.message : "Failed to load record details."}
            </AlertDescription>
          </Alert>
        )}

        {query.data && (
          <div className="flex flex-col divide-y divide-border/50">
            {/* First render declared columns with their titles */}
            {resource.columns.map((col) => {
              const val = getDottedValue(query.data, col.path)
              return (
                <div key={col.path} className="flex items-center justify-between gap-4 py-2.5 text-sm">
                  <span className="font-medium text-muted-foreground text-xs">{col.title}</span>
                  <div className="text-right">
                    <CellRenderer render={col.render} value={val} />
                  </div>
                </div>
              )
            })}

            {/* Then display any extra fields from the response not in declared columns */}
            {typeof query.data === "object" &&
              query.data !== null &&
              Object.entries(query.data).map(([key, val]) => {
                if (resource.columns.some((c) => c.path === key || c.path.startsWith(key + "."))) {
                  return null
                }
                return (
                  <div key={key} className="flex items-center justify-between gap-4 py-2.5 text-sm">
                    <span className="font-medium text-muted-foreground text-xs">{key}</span>
                    <div className="text-right text-xs">
                      {typeof val === "object" && val !== null ? (
                        <pre className="text-left font-mono bg-muted p-1.5 rounded text-[11px] max-w-[240px] overflow-x-auto">
                          {JSON.stringify(val, null, 2)}
                        </pre>
                      ) : (
                        <span>{String(val ?? "—")}</span>
                      )}
                    </div>
                  </div>
                )
              })}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
