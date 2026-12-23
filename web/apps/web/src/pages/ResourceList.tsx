import { useState } from "react"
import {
  useQuery,
  useMutation,
  useQueryClient,
  keepPreviousData,
} from "@tanstack/react-query"
import { HugeiconsIcon } from "@hugeicons/react"
import {
  ArrowDown01Icon,
  ArrowRight01Icon,
  ArrowUp01Icon,
  Download01Icon,
  LayoutThreeColumnIcon,
  PlusSignIcon,
} from "@hugeicons/core-free-icons"

import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select"
import { toast } from "@workspace/ui/components/toast"
import { cn } from "@workspace/ui/lib/utils"

import { fetchAllRows } from "@/lib/allRows"
import { bots, ApiError } from "@/lib/api"
import { downloadCsv, toCsv } from "@/lib/csv"
import { useIdempotencyKey } from "@/lib/idempotency"
import { audienceReady } from "@/lib/audience"
import { useBotSchema } from "@/lib/botSchema"
import type { SchemaColumn, SchemaResource } from "@/lib/schema"
import { useCanWrite } from "@/lib/auth"
import { FilterBar } from "@/components/FilterBar"
import { CellRenderer } from "@/components/renderers/CellRenderer"
import { ActionButton } from "@/components/ActionButton"
import { RelatedLinks, type OpenResource } from "@/components/RelatedLinks"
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
import {
  headerSort,
  loadTablePrefs,
  nextSort,
  PAGE_SIZES,
  saveTablePrefs,
  visibleColumns,
  type TablePrefs,
} from "@/lib/tablePrefs"
import { ResourceDetail } from "./ResourceDetail"

interface ResourceListProps {
  botId: string
  resource: SchemaResource
  schemaHash?: string
  /** Filters to open with, e.g. after following a related link. */
  initialFilters?: Record<string, string>
  onOpenResource: OpenResource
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
  initialFilters,
  onOpenResource,
}: ResourceListProps) {
  const canWrite = useCanWrite()
  const [filterValues, setFilterValues] = useState<Record<string, string>>(
    initialFilters ?? {}
  )
  // Picked rows by key, keeping each id in the type the bot sent it. The pick
  // survives paging and filtering, so rows can be gathered across searches.
  const [picked, setPicked] = useState<Map<string, unknown>>(new Map())
  const pick = (ids: [string, unknown][], on: boolean) =>
    setPicked((prev) => {
      const next = new Map(prev)
      for (const [k, v] of ids) {
        if (on) next.set(k, v)
        else next.delete(k)
      }
      return next
    })
  const [selectedRowId, setSelectedRowId] = useState<string | null>(null)
  const [createOpen, setCreateOpen] = useState(false)
  const [editing, setEditing] = useState<{
    rowId: string
    row: unknown
  } | null>(null)

  const rowActions = resource.row_actions ?? []
  const canEdit = !!resource.update && canWrite
  const bulkActions = canWrite ? (resource.bulk_actions ?? []) : []
  const canPick = bulkActions.length > 0
  // The detail dialog lists the related links; without one they go in the row.
  const inlineRelated = resource.detail ? [] : (resource.related ?? [])
  const hasRowActions =
    inlineRelated.length > 0 || rowActions.length > 0 || canEdit

  // Cursor pagination: a stack of cursors, one per visited page. Index 0 is the
  // first page (empty cursor). Next pushes the server's next_cursor; Prev pops.
  const [pageStack, setPageStack] = useState<string[]>([""])
  const pageIndex = pageStack.length - 1
  const cursor = pageStack[pageIndex]

  const paginated = resource.request.pagination === "cursor"

  // View preferences. The workspace remounts this page per resource, so reading
  // storage once is enough.
  const [prefs, setPrefs] = useState(() => loadTablePrefs(botId, resource.id))
  const updatePrefs = (next: TablePrefs) => {
    setPrefs(next)
    saveTablePrefs(botId, resource.id, next)
  }
  const columns = visibleColumns(resource.columns, prefs.hidden)
  const sortFilter = headerSort(resource.filters, resource.columns)
  const sort = sortFilter ? (filterValues[sortFilter.param] ?? "") : ""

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
      prefs.pageSize,
    ],
    queryFn: () => {
      const params: Record<string, string> = { ...filterValues }
      if (cursor) params.cursor = cursor
      if (paginated && prefs.pageSize) params.limit = String(prefs.pageSize)
      return bots.getResource(botId, resource.id, params)
    },
    // Keep the previous page visible while the next one loads, so the table
    // doesn't collapse to a skeleton (no scrollbar flash, no layout jump).
    placeholderData: keepPreviousData,
  })

  const rawRows = getDottedValue(data, resource.rows_path)
  const rows: unknown[] = Array.isArray(rawRows) ? rawRows : []
  const pageIds = rows
    .map((r) => getDottedValue(r, resource.row_id_path))
    .filter((id) => id != null)
    .map((id): [string, unknown] => [String(id), id])
  const pickedHere = pageIds.filter(([k]) => picked.has(k)).length
  const hasRowsPathError =
    !isLoading && !isError && data != null && !Array.isArray(rawRows)

  const nextCursor = paginated
    ? (data as { next_cursor?: string } | undefined)?.next_cursor || null
    : null

  const req = resource.request
  const pageSize = prefs.pageSize ?? req.default_limit ?? 50
  const subtitle = [
    "Schema resource",
    `${req.method.toUpperCase()} ${req.path}`,
    paginated ? `${pageSize} per page` : null,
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

      <div className="flex flex-wrap items-center gap-2">
        <FilterBar
          filters={resource.filters.filter((f) => f !== sortFilter)}
          values={Object.fromEntries(
            Object.entries(filterValues).filter(
              ([k]) => k !== sortFilter?.param
            )
          )}
          onChange={handleFilterChange}
          onClear={() => {
            setPageStack([""])
            // Sorting has its own control in the header; keep it.
            setFilterValues(sortFilter && sort ? { [sortFilter.param]: sort } : {})
          }}
        />
        <ExportButton
          botId={botId}
          resource={resource}
          columns={columns}
          filters={filterValues}
        />
        <ColumnPicker
          all={resource.columns}
          shown={columns}
          onChange={(hidden) => updatePrefs({ ...prefs, hidden })}
        />
      </div>

      {picked.size > 0 && (
        <div
          role="region"
          aria-label="Selected rows"
          className="ton-card sticky top-2 z-10 flex flex-wrap items-center gap-3 px-4 py-2.5"
        >
          <span className="text-sm font-semibold tabular-nums">
            {picked.size} selected
          </span>
          <button
            type="button"
            className="ton-link"
            onClick={() => setPicked(new Map())}
          >
            Clear selection
          </button>
          <div className="ml-auto flex flex-wrap gap-2">
            {bulkActions.map((a) => (
              <ActionButton
                key={a.id}
                botId={botId}
                action={a}
                resourceId={resource.id}
                bulkIds={[...picked.values()]}
                tone="primary"
                onDone={() => setPicked(new Map())}
              />
            ))}
          </div>
        </div>
      )}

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
          {Object.keys(filterValues).some((k) => k !== sortFilter?.param)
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
                {canPick && (
                  <th className="w-10">
                    <input
                      type="checkbox"
                      className="ton-check"
                      aria-label="Select all rows on this page"
                      checked={
                        pageIds.length > 0 && pickedHere === pageIds.length
                      }
                      ref={(el) => {
                        if (el)
                          el.indeterminate =
                            pickedHere > 0 && pickedHere < pageIds.length
                      }}
                      onChange={(e) => pick(pageIds, e.target.checked)}
                    />
                  </th>
                )}
                {columns.map((col) => (
                  <HeaderCell
                    key={col.path}
                    col={col}
                    options={sortFilter?.options ?? []}
                    sort={sort}
                    onSort={(v) => handleFilterChange(sortFilter!.param, v)}
                  />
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
                    {canPick && (
                      // The whole cell swallows the click, so a near miss does
                      // not open the row.
                      <td onClick={(e) => e.stopPropagation()}>
                        {rowId != null && (
                          <input
                            type="checkbox"
                            className="ton-check"
                            aria-label={`Select ${key}`}
                            checked={picked.has(key)}
                            onChange={(e) =>
                              pick([[key, rowId]], e.target.checked)
                            }
                          />
                        )}
                      </td>
                    )}
                    {columns.map((col) => (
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
                          <RelatedLinks
                            related={inlineRelated}
                            row={row}
                            onOpen={onOpenResource}
                          />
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
          leading={
            <Select
              value={String(pageSize)}
              onValueChange={(v) => {
                // A cursor belongs to the page size it was issued for.
                setPageStack([""])
                updatePrefs({ ...prefs, pageSize: Number(v) })
              }}
            >
              <SelectTrigger className="ton-pill" aria-label="Rows per page">
                <SelectValue>{(v) => `${v} per page`}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {(PAGE_SIZES.includes(pageSize)
                  ? PAGE_SIZES
                  : [...PAGE_SIZES, pageSize].sort((a, b) => a - b)
                ).map((n) => (
                  <SelectItem key={n} value={String(n)}>
                    {n}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          }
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
          onOpenResource={onOpenResource}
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

function HeaderCell({
  col,
  options,
  sort,
  onSort,
}: {
  col: SchemaColumn
  options: string[]
  sort: string
  onSort: (value: string) => void
}) {
  const sortable = options.some(
    (o) => o === `${col.path}:asc` || o === `${col.path}:desc`
  )
  if (!sortable) return <th>{col.title}</th>
  const dir =
    sort === `${col.path}:asc`
      ? "ascending"
      : sort === `${col.path}:desc`
        ? "descending"
        : undefined
  return (
    <th aria-sort={dir ?? "none"}>
      <button
        type="button"
        className="ton-sort"
        data-active={!!dir}
        onClick={() => onSort(nextSort(options, col.path, sort))}
      >
        {col.title}
        <HugeiconsIcon
          icon={dir === "ascending" ? ArrowUp01Icon : ArrowDown01Icon}
        />
      </button>
    </th>
  )
}

/** Rows one export may hold, so a huge table can't run on unnoticed. */
const MAX_EXPORT = 10_000

// ExportButton saves the filtered table (every page, visible columns) as CSV.
function ExportButton({
  botId,
  resource,
  columns,
  filters,
}: {
  botId: string
  resource: SchemaResource
  columns: SchemaColumn[]
  filters: Record<string, string>
}) {
  const run = useMutation({
    mutationFn: () => fetchAllRows(botId, resource, filters, MAX_EXPORT),
    onSuccess: ({ rows, truncated }) => {
      const day = new Date().toISOString().slice(0, 10)
      downloadCsv(`${resource.id}-${day}.csv`, toCsv(columns, rows))
      toast.add({
        title: `Exported ${rows.length.toLocaleString()} rows`,
        description: truncated
          ? "The table has more rows than one export holds. Narrow the filters to get the rest."
          : undefined,
        type: truncated ? "warning" : "success",
      })
    },
    onError: (e) => {
      toast.add({
        title: `Could not export ${resource.title}`,
        description: e instanceof ApiError ? e.message : "Please try again.",
        type: "error",
      })
    },
  })
  return (
    <button
      type="button"
      className="ton-pill ml-auto"
      disabled={run.isPending}
      title="Every page of this table, with the current filters and visible columns"
      onClick={() => run.mutate()}
    >
      <HugeiconsIcon icon={Download01Icon} />
      {run.isPending ? "Exporting…" : "Export CSV"}
    </button>
  )
}

function ColumnPicker({
  all,
  shown,
  onChange,
}: {
  all: SchemaColumn[]
  shown: SchemaColumn[]
  onChange: (hidden: string[]) => void
}) {
  if (all.length < 2) return null
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="ton-pill"
        data-active={shown.length < all.length}
      >
        <HugeiconsIcon icon={LayoutThreeColumnIcon} />
        Columns
        {shown.length < all.length && ` ${shown.length}/${all.length}`}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        {all.map((col) => {
          const on = shown.includes(col)
          return (
            <DropdownMenuCheckboxItem
              key={col.path}
              checked={on}
              // The last visible column stays: an empty table helps nobody.
              disabled={on && shown.length === 1}
              closeOnClick={false}
              onCheckedChange={(next) =>
                onChange(
                  all
                    .filter((c) => (c === col ? !next : !shown.includes(c)))
                    .map((c) => c.path)
                )
              }
            >
              {col.title}
            </DropdownMenuCheckboxItem>
          )
        })}
      </DropdownMenuContent>
    </DropdownMenu>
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
  const fields = useBotSchema()?.schema.audience?.fields
  const ready = audienceReady(resource.create?.input_schema, value, fields)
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
            disabled={create.isPending || !ready}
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
