import { useState } from "react"
import {
  useQuery,
  useMutation,
  useQueryClient,
  keepPreviousData,
} from "@tanstack/react-query"
import { HugeiconsIcon } from "@hugeicons/react"
import {
  Download01Icon,
  LayoutThreeColumnIcon,
  PlusSignIcon,
} from "@hugeicons/core-free-icons"
import { toast } from "sonner"

import { Button } from "@workspace/ui/components/button"
import { Card } from "@workspace/ui/components/card"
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
import { useIsMobile } from "@workspace/ui/hooks/use-mobile"

import { fetchAllRows } from "@/lib/allRows"
import { bots, ApiError } from "@/lib/api"
import { downloadCsv, toCsv } from "@/lib/csv"
import { useIdempotencyKey } from "@/lib/idempotency"
import { audienceReady } from "@/lib/audience"
import { useBotSchema } from "@/lib/botSchema"
import type { SchemaColumn, SchemaResource } from "@/lib/schema"
import { useCanWrite } from "@/lib/auth"
import { FilterBar } from "@/components/FilterBar"
import { ActionButton } from "@/components/ActionButton"
import { errorText } from "@/lib/error"
import {
  CursorPager,
  EmptyCard,
  ErrorNotice,
  FormDialog,
  LoadingRows,
  PageTitle,
} from "@/components/page"
import { RelatedLinks, type OpenResource } from "@/components/RelatedLinks"
import { RowList, RowTable, type RowView } from "@/components/ResourceRows"
import { SchemaForm } from "@/components/SchemaForm"
import { EditRowDialog } from "@/components/EditRowDialog"
import { schemaDefaults } from "@/lib/schemaDefaults"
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
  const isMobile = useIsMobile()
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

  const view: RowView = {
    columns,
    rows: rows.map((row, i) => {
      const rowId = getDottedValue(row, resource.row_id_path)
      return { row, id: rowId, key: rowId != null ? String(rowId) : `row-${i}` }
    }),
    busy: isFetching,
    sort,
    sortOptions: sortFilter?.options ?? [],
    onSort: (path) =>
      handleFilterChange(
        sortFilter!.param,
        nextSort(sortFilter!.options ?? [], path, sort)
      ),
    picked: canPick ? picked : undefined,
    onPick: pick,
    onOpen: resource.detail
      ? (rowId) => setSelectedRowId(String(rowId))
      : undefined,
    renderActions: hasRowActions
      ? ({ row, id }) => (
          <>
            <RelatedLinks
              related={inlineRelated}
              row={row}
              onOpen={onOpenResource}
            />
            {canEdit && id != null && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setEditing({ rowId: String(id), row })}
              >
                {resource.update?.label || "Edit"}
              </Button>
            )}
            {rowActions.map((act) => (
              <ActionButton
                key={act.id}
                botId={botId}
                action={act}
                resourceId={resource.id}
                rowId={id != null ? String(id) : ""}
                onDone={() => refetch()}
              />
            ))}
          </>
        )
      : undefined,
  }

  return (
    <>
      <PageTitle
        title={resource.title}
        description={subtitle}
        actions={
          resource.create &&
          canWrite && (
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <HugeiconsIcon icon={PlusSignIcon} strokeWidth={2} />
              {resource.create.label || `New ${singular(resource.title)}`}
            </Button>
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
            setFilterValues(
              sortFilter && sort ? { [sortFilter.param]: sort } : {}
            )
          }}
        />
        <div className="flex gap-2 sm:ms-auto">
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
      </div>

      {picked.size > 0 && (
        <Card
          role="region"
          aria-label="Selected rows"
          className="sticky top-2 z-10 flex-row flex-wrap items-center gap-2 py-2 ps-4 pe-2"
        >
          <span className="text-[15px]/5 font-bold tabular-nums">
            {picked.size} selected
          </span>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setPicked(new Map())}
          >
            Clear selection
          </Button>
          <div className="ms-auto flex flex-wrap gap-2">
            {bulkActions.map((a) => (
              <ActionButton
                key={a.id}
                botId={botId}
                action={a}
                resourceId={resource.id}
                bulkIds={[...picked.values()]}
                variant="default"
                onDone={() => setPicked(new Map())}
              />
            ))}
          </div>
        </Card>
      )}

      {isError && (
        <ErrorNotice
          title={`Could not load ${resource.title}`}
          error={error}
          onRetry={() => refetch()}
        />
      )}

      {hasRowsPathError && (
        <ErrorNotice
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

      {isLoading && <LoadingRows />}

      {!isLoading && !isError && !hasRowsPathError && rows.length === 0 && (
        <EmptyCard title={`No ${resource.title.toLowerCase()} found`}>
          {Object.keys(filterValues).some((k) => k !== sortFilter?.param)
            ? "No records matched your active filters."
            : "No items have been recorded yet."}
        </EmptyCard>
      )}

      {!isLoading &&
        rows.length > 0 &&
        (isMobile ? <RowList {...view} /> : <RowTable {...view} />)}

      {paginated && !isLoading && rows.length > 0 && (
        <CursorPager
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
              <SelectTrigger size="sm" aria-label="Rows per page">
                <SelectValue>{`${pageSize} per page`}</SelectValue>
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
    </>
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
      toast[truncated ? "warning" : "success"](
        `Exported ${rows.length.toLocaleString()} rows`,
        {
          description: truncated
            ? "The table has more rows than one export holds. Narrow the filters to get the rest."
            : undefined,
        }
      )
    },
    onError: (e) => {
      toast.error(`Could not export ${resource.title}`, {
        description: errorText(e),
      })
    },
  })
  return (
    <Button
      size="sm"
      variant="secondary"
      loading={run.isPending}
      title="Every page of this table, with the current filters and visible columns"
      onClick={() => run.mutate()}
    >
      <HugeiconsIcon icon={Download01Icon} strokeWidth={2} />
      Export CSV
    </Button>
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
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="secondary">
          <HugeiconsIcon icon={LayoutThreeColumnIcon} strokeWidth={2} />
          Columns
          {shown.length < all.length && ` ${shown.length}/${all.length}`}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {all.map((col) => {
          const on = shown.includes(col)
          return (
            <DropdownMenuCheckboxItem
              key={col.path}
              checked={on}
              // The last visible column stays: an empty table helps nobody.
              disabled={on && shown.length === 1}
              // Stays open, to change more than one.
              onSelect={(e) => e.preventDefault()}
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
      toast.success(`${resource.title}: record created`)
      idem.reset()
      setValue(schemaDefaults(resource.create?.input_schema))
      queryClient.invalidateQueries({
        queryKey: ["resource", botId, resource.id],
      })
      onCreated()
    },
    onError: (e) => {
      toast.error("Could not create the record", { description: errorText(e) })
    },
  })

  return (
    <FormDialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={label}
      description={`Create a record in ${resource.title}. Fields come from the bot's schema; the bot validates and stores it.`}
      footer={
        <Button
          loading={create.isPending}
          disabled={!ready}
          onClick={() => create.mutate(value)}
        >
          Create
        </Button>
      }
    >
      <SchemaForm
        schema={resource.create?.input_schema}
        value={value}
        onChange={setValue}
      />
    </FormDialog>
  )
}
