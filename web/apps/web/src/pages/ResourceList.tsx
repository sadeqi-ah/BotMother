import { useState } from "react"
import {
  useQuery,
  useMutation,
  useQueryClient,
  keepPreviousData,
} from "@tanstack/react-query"
import { HugeiconsIcon } from "@hugeicons/react"
import { ArrowRight01Icon, PlusSignIcon } from "@hugeicons/core-free-icons"

import { toast } from "@workspace/ui/components/toast"
import { cn } from "@workspace/ui/lib/utils"

import { bots, ApiError } from "@/lib/api"
import { useIdempotencyKey } from "@/lib/idempotency"
import type { SchemaResource } from "@/lib/schema"
import { useCanWrite } from "@/lib/auth"
import { FilterBar } from "@/components/FilterBar"
import { CellRenderer } from "@/components/renderers/CellRenderer"
import { ActionButton } from "@/components/ActionButton"
import { SchemaForm } from "@/components/SchemaForm"
import { EditRowDialog } from "@/components/EditRowDialog"
import { schemaDefaults } from "@/lib/schemaDefaults"
import {
  EmptyCard,
  ErrorCard,
  PageHeader,
  Pager,
  SkeletonRows,
  TonButton,
  TonDialog,
} from "@/components/ton/ui"
import { getDottedValue } from "@/lib/renderers"
import { ResourceDetail } from "./ResourceDetail"

interface ResourceListProps {
  botId: string
  resource: SchemaResource
  schemaHash?: string
}

// "Users" → "user" for the create button. Cosmetic only; a declared
// create.label always wins.
function singular(title: string) {
  const t = title.toLowerCase()
  return t.length > 3 && t.endsWith("s") && !t.endsWith("ss")
    ? t.slice(0, -1)
    : t
}

export function ResourceList({
  botId,
  resource,
  schemaHash,
}: ResourceListProps) {
  const canWrite = useCanWrite()
  const [filterValues, setFilterValues] = useState<Record<string, string>>({})
  const [selectedRowId, setSelectedRowId] = useState<string | null>(null)
  const [createOpen, setCreateOpen] = useState(false)
  const [editing, setEditing] = useState<{
    rowId: string
    row: unknown
  } | null>(null)

  const rowActions = resource.row_actions ?? []
  const canEdit = !!resource.update && canWrite
  const hasRowActions = rowActions.length > 0 || canEdit

  // Cursor pagination: a stack of cursors, one per visited page. Index 0 is the
  // first page (empty cursor). Next pushes the server's next_cursor; Prev pops.
  const [pageStack, setPageStack] = useState<string[]>([""])
  const pageIndex = pageStack.length - 1
  const cursor = pageStack[pageIndex]

  const paginated = resource.request.pagination === "cursor"

  // Any filter change resets pagination back to the first page.
  const handleFilterChange = (param: string, value: string) => {
    setPageStack([""])
    setFilterValues((prev) => {
      const next = { ...prev }
      if (value === "") delete next[param]
      else next[param] = value
      return next
    })
  }

  const { data, isLoading, isFetching, isError, error, refetch } = useQuery({
    queryKey: [
      "resource",
      botId,
      resource.id,
      schemaHash,
      filterValues,
      cursor,
    ],
    queryFn: () => {
      const params: Record<string, string> = { ...filterValues }
      if (cursor) params.cursor = cursor
      return bots.getResource(botId, resource.id, params)
    },
    // Keep the previous page visible while the next one loads, so the table
    // doesn't collapse to a skeleton (no scrollbar flash, no layout jump).
    placeholderData: keepPreviousData,
  })

  const rawRows = getDottedValue(data, resource.rows_path)
  const rows: unknown[] = Array.isArray(rawRows) ? rawRows : []
  const hasRowsPathError =
    !isLoading && !isError && data != null && !Array.isArray(rawRows)

  const nextCursor = paginated
    ? (data as { next_cursor?: string } | undefined)?.next_cursor || null
    : null

  const req = resource.request
  const subtitle = [
    "Schema resource",
    `${req.method.toUpperCase()} ${req.path}`,
    req.default_limit ? `${req.default_limit} per page` : null,
  ]
    .filter(Boolean)
    .join(" · ")

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={resource.title}
        subtitle={subtitle}
        actions={
          resource.create &&
          canWrite && (
            <TonButton
              tone="primary"
              icon={PlusSignIcon}
              onClick={() => setCreateOpen(true)}
            >
              {resource.create.label || `New ${singular(resource.title)}`}
            </TonButton>
          )
        }
      />

      <FilterBar
        filters={resource.filters}
        values={filterValues}
        onChange={handleFilterChange}
        onClear={() => {
          setPageStack([""])
          setFilterValues({})
        }}
      />

      {isError && (
        <ErrorCard
          title={`Could not load ${resource.title}`}
          error={error}
          onRetry={() => refetch()}
        />
      )}

      {hasRowsPathError && (
        <ErrorCard
          title="Schema extraction error"
          error={
            new ApiError(
              0,
              "rows_path",
              `The response path “${resource.rows_path}” did not resolve to an array.`,
              false
            )
          }
        />
      )}

      {isLoading && <SkeletonRows />}

      {!isLoading && !isError && !hasRowsPathError && rows.length === 0 && (
        <EmptyCard title={`No ${resource.title.toLowerCase()} found`}>
          {Object.keys(filterValues).length > 0
            ? "No records matched your active filters."
            : "No items have been recorded yet."}
        </EmptyCard>
      )}

      {!isLoading && rows.length > 0 && (
        <div className="ton-card ton-scroll overflow-x-auto">
          <table
            className={cn(
              "ton-table",
              isFetching && "opacity-60 transition-opacity"
            )}
          >
            <thead>
              <tr>
                {resource.columns.map((col) => (
                  <th key={col.path}>{col.title}</th>
                ))}
                {hasRowActions && (
                  <th className="text-right" aria-label="Actions" />
                )}
                {resource.detail && <th className="w-8" aria-hidden />}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, idx) => {
                const rowId = getDottedValue(row, resource.row_id_path)
                const key = rowId != null ? String(rowId) : `row-${idx}`
                const clickable = !!resource.detail && rowId != null
                return (
                  <tr
                    key={key}
                    data-clickable={clickable}
                    onClick={() => clickable && setSelectedRowId(String(rowId))}
                  >
                    {resource.columns.map((col) => (
                      <td key={col.path}>
                        <CellRenderer
                          render={col.render}
                          value={getDottedValue(row, col.path)}
                        />
                      </td>
                    ))}
                    {hasRowActions && (
                      <td className="text-right">
                        <div className="flex items-center justify-end gap-1">
                          {canEdit && rowId != null && (
                            <button
                              type="button"
                              className="ton-link"
                              onClick={(e) => {
                                e.stopPropagation()
                                setEditing({ rowId: String(rowId), row })
                              }}
                            >
                              {resource.update?.label || "Edit"}
                            </button>
                          )}
                          {rowActions.map((act) => (
                            <ActionButton
                              key={act.id}
                              botId={botId}
                              action={act}
                              resourceId={resource.id}
                              rowId={rowId != null ? String(rowId) : ""}
                              appearance="link"
                              onDone={() => refetch()}
                            />
                          ))}
                        </div>
                      </td>
                    )}
                    {resource.detail && (
                      <td className="text-right">
                        <HugeiconsIcon
                          icon={ArrowRight01Icon}
                          className="ml-auto size-4 text-[var(--ton-text-3)]"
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

      {paginated && !isLoading && rows.length > 0 && (
        <Pager
          page={pageIndex + 1}
          canPrev={pageIndex > 0}
          canNext={!!nextCursor}
          busy={isFetching}
          onPrev={() =>
            setPageStack((s) => (s.length > 1 ? s.slice(0, -1) : s))
          }
          onNext={() => nextCursor && setPageStack((s) => [...s, nextCursor])}
        />
      )}

      {resource.detail && (
        <ResourceDetail
          botId={botId}
          resource={resource}
          rowId={selectedRowId}
          open={selectedRowId !== null}
          onClose={() => setSelectedRowId(null)}
          onChanged={() => refetch()}
          onEdit={
            canEdit
              ? (rowId, row) => {
                  setSelectedRowId(null)
                  setEditing({ rowId, row })
                }
              : undefined
          }
        />
      )}

      {resource.update && (
        <EditRowDialog
          botId={botId}
          resource={resource}
          target={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null)
            refetch()
          }}
        />
      )}

      {resource.create && (
        <CreateRowDialog
          botId={botId}
          resource={resource}
          open={createOpen}
          onClose={() => setCreateOpen(false)}
          onCreated={() => {
            setCreateOpen(false)
            refetch()
          }}
        />
      )}
    </div>
  )
}

// CreateRowDialog renders a resource's create.input_schema as a form and POSTs
// through the signed proxy. Kept in this file since it is only used here.
function CreateRowDialog({
  botId,
  resource,
  open,
  onClose,
  onCreated,
}: {
  botId: string
  resource: SchemaResource
  open: boolean
  onClose: () => void
  onCreated: () => void
}) {
  const queryClient = useQueryClient()
  const [value, setValue] = useState<Record<string, unknown>>(() =>
    schemaDefaults(resource.create?.input_schema)
  )
  const label = resource.create?.label || `New ${singular(resource.title)}`

  const idem = useIdempotencyKey()
  const create = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      bots.createRow(botId, resource.id, body, idem.keyFor(body)),
    onSuccess: () => {
      toast.add({ title: `${resource.title}: record created`, type: "success" })
      idem.reset()
      setValue(schemaDefaults(resource.create?.input_schema))
      queryClient.invalidateQueries({
        queryKey: ["resource", botId, resource.id],
      })
      onCreated()
    },
    onError: (e) => {
      toast.add({
        title: "Could not create the record",
        description: e instanceof ApiError ? e.message : "Please try again.",
        type: "error",
      })
    },
  })

  return (
    <TonDialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      closable
      title={label}
      description={`Create a record in ${resource.title}. Fields come from the bot's schema; the bot validates and stores it.`}
      footer={
        <>
          <TonButton tone="ghost" onClick={onClose} disabled={create.isPending}>
            Cancel
          </TonButton>
          <TonButton
            loading={create.isPending}
            tone="primary"
            icon={PlusSignIcon}
            disabled={create.isPending}
            onClick={() => create.mutate(value)}
          >
            Create
          </TonButton>
        </>
      }
    >
      <SchemaForm
        schema={resource.create?.input_schema}
        value={value}
        onChange={setValue}
      />
    </TonDialog>
  )
}
