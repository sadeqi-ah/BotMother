import { useEffect, useState } from "react"
import { useQuery, keepPreviousData } from "@tanstack/react-query"
import { HugeiconsIcon } from "@hugeicons/react"
import {
  Alert02Icon,
  ArrowRight01Icon,
  ArrowLeft01Icon,
} from "@hugeicons/core-free-icons"

import { Button } from "@workspace/ui/components/button"
import { Skeleton } from "@workspace/ui/components/skeleton"
import {
  Empty,
  EmptyHeader,
  EmptyTitle,
  EmptyDescription,
} from "@workspace/ui/components/empty"
import { Alert, AlertTitle, AlertDescription } from "@workspace/ui/components/alert"
import { cn } from "@workspace/ui/lib/utils"

import { bots, ApiError } from "@/lib/api"
import type { SchemaResource } from "@/lib/schema"
import { FilterBar } from "@/components/FilterBar"
import { CellRenderer } from "@/components/renderers/CellRenderer"
import { getDottedValue } from "@/lib/renderers"
import { ResourceDetail } from "./ResourceDetail"

interface ResourceListProps {
  botId: string
  resource: SchemaResource
  schemaHash?: string
}

export function ResourceList({ botId, resource, schemaHash }: ResourceListProps) {
  const [filterValues, setFilterValues] = useState<Record<string, string>>({})
  const [selectedRowId, setSelectedRowId] = useState<string | null>(null)

  // Cursor pagination: a stack of cursors, one per visited page. Index 0 is the
  // first page (empty cursor). Next pushes the server's next_cursor; Prev pops.
  const [pageStack, setPageStack] = useState<string[]>([""])
  const pageIndex = pageStack.length - 1
  const cursor = pageStack[pageIndex]

  const paginated = resource.request.pagination === "cursor"

  const handleFilterChange = (param: string, value: string) => {
    setFilterValues((prev) => {
      const next = { ...prev }
      if (value === "") {
        delete next[param]
      } else {
        next[param] = value
      }
      return next
    })
  }

  const handleClearFilters = () => setFilterValues({})

  // Any filter change resets pagination back to the first page.
  useEffect(() => {
    setPageStack([""])
  }, [filterValues])

  const { data, isLoading, isFetching, isError, error, refetch } = useQuery({
    queryKey: ["resource", botId, resource.id, schemaHash, filterValues, cursor],
    queryFn: () => {
      const params: Record<string, string> = { ...filterValues }
      if (cursor) params.cursor = cursor
      return bots.getResource(botId, resource.id, params)
    },
    // Keep the previous page visible while the next one loads, so the table
    // doesn't collapse to a skeleton (no scrollbar flash, no layout jump).
    placeholderData: keepPreviousData,
  })

  const rows: unknown[] = (() => {
    const arr = getDottedValue(data, resource.rows_path)
    return Array.isArray(arr) ? arr : []
  })()

  const hasRowsPathError =
    !isLoading &&
    !isError &&
    data != null &&
    !Array.isArray(getDottedValue(data, resource.rows_path))

  const nextCursor = paginated ? (data as any)?.next_cursor || null : null
  const canPrev = pageIndex > 0
  const canNext = !!nextCursor

  const goNext = () => {
    if (nextCursor) setPageStack((s) => [...s, nextCursor])
  }
  const goPrev = () => {
    setPageStack((s) => (s.length > 1 ? s.slice(0, -1) : s))
  }

  return (
    <div className="flex flex-col gap-4">
      <FilterBar
        filters={resource.filters}
        values={filterValues}
        onChange={handleFilterChange}
        onClear={handleClearFilters}
      />

      {isError && (
        <Alert variant="destructive">
          <HugeiconsIcon icon={Alert02Icon} data-icon="inline-start" />
          <AlertTitle>Error loading {resource.title}</AlertTitle>
          <AlertDescription className="flex items-center justify-between">
            <span>{error instanceof ApiError ? error.message : "Failed to fetch resource."}</span>
            <Button variant="outline" size="sm" onClick={() => refetch()}>
              Retry
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {hasRowsPathError && (
        <Alert variant="destructive">
          <AlertTitle>Schema extraction error</AlertTitle>
          <AlertDescription>
            The response path <code>{resource.rows_path}</code> did not resolve to an array.
          </AlertDescription>
        </Alert>
      )}

      {isLoading && (
        <div className="flex flex-col gap-2">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      )}

      {!isLoading && !isError && rows.length === 0 && (
        <Empty className="py-12 border border-dashed border-border rounded-lg">
          <EmptyHeader>
            <EmptyTitle>No {resource.title.toLowerCase()} found</EmptyTitle>
            <EmptyDescription>
              {Object.keys(filterValues).length > 0
                ? "No records matched your active filters."
                : "No items have been recorded yet."}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}

      {!isLoading && rows.length > 0 && (
        <div className="overflow-x-auto rounded-md border border-border bg-card">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border bg-muted/40 text-xs font-medium text-muted-foreground">
              <tr>
                {resource.columns.map((col) => (
                  <th key={col.path} className="px-4 py-3 whitespace-nowrap">
                    {col.title}
                  </th>
                ))}
                {resource.detail && <th className="px-4 py-3 w-8" />}
              </tr>
            </thead>
            <tbody className={cn("divide-y divide-border/40", isFetching && "opacity-60 transition-opacity")}>
              {rows.map((row, idx) => {
                const rowId = getDottedValue(row, resource.row_id_path)
                const key = rowId != null ? String(rowId) : `row-${idx}`
                return (
                  <tr
                    key={key}
                    onClick={() => {
                      if (resource.detail && rowId != null) {
                        setSelectedRowId(String(rowId))
                      }
                    }}
                    className={cn(
                      "transition-colors",
                      resource.detail
                        ? "cursor-pointer hover:bg-muted/40"
                        : "hover:bg-muted/20"
                    )}
                  >
                    {resource.columns.map((col) => {
                      const val = getDottedValue(row, col.path)
                      return (
                        <td key={col.path} className="px-4 py-3 whitespace-nowrap">
                          <CellRenderer render={col.render} value={val} />
                        </td>
                      )
                    })}
                    {resource.detail && (
                      <td className="px-4 py-3 text-right">
                        <HugeiconsIcon
                          icon={ArrowRight01Icon}
                          className="size-4 text-muted-foreground opacity-50"
                        />
                      </td>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Cursor pagination controls */}
      {paginated && !isLoading && rows.length > 0 && (canPrev || canNext) && (
        <div className="flex items-center justify-between">
          <span className="text-xs text-muted-foreground">Page {pageIndex + 1}</span>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={goPrev}
              disabled={!canPrev || isFetching}
            >
              <HugeiconsIcon icon={ArrowLeft01Icon} data-icon="inline-start" />
              Previous
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={goNext}
              disabled={!canNext || isFetching}
            >
              Next
              <HugeiconsIcon icon={ArrowRight01Icon} data-icon="inline-end" />
            </Button>
          </div>
        </div>
      )}

      {resource.detail && (
        <ResourceDetail
          botId={botId}
          resource={resource}
          rowId={selectedRowId}
          open={selectedRowId !== null}
          onClose={() => setSelectedRowId(null)}
        />
      )}
    </div>
  )
}
