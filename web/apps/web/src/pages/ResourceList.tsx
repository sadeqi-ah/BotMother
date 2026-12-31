import { Fragment, useMemo, useState } from "react"
import {
  useQuery,
  useMutation,
  useQueryClient,
  keepPreviousData,
} from "@tanstack/react-query"
import { HugeiconsIcon } from "@hugeicons/react"
import { PlusSignIcon } from "@hugeicons/core-free-icons"
import { toast } from "sonner"

import { Button } from "@workspace/ui/components/button"
import {
  DataTable,
  type DataTableColumn,
  type DataTableItem,
  type DataTableQuery,
} from "@workspace/ui/components/data-table"
import {
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@workspace/ui/components/dropdown-menu"

import { fetchAllRows } from "@/lib/allRows"
import { bots, ApiError } from "@/lib/api"
import { downloadCsv, toCsv } from "@/lib/csv"
import { useIdempotencyKey } from "@/lib/idempotency"
import { audienceReady } from "@/lib/audience"
import { useBotSchema } from "@/lib/botSchema"
import { relatedLinks } from "@/lib/related"
import type { SchemaColumn, SchemaFilter, SchemaResource } from "@/lib/schema"
import { useCanWrite } from "@/lib/auth"
import { ActionButton } from "@/components/ActionButton"
import { errorText } from "@/lib/error"
import { ErrorNotice, FormDialog, PageTitle } from "@/components/page"
import type { OpenResource } from "@/components/RelatedLinks"
import { CellRenderer } from "@/components/renderers/CellRenderer"
import { SchemaForm } from "@/components/SchemaForm"
import { EditRowDialog } from "@/components/EditRowDialog"
import { useAction } from "@/components/useAction"
import { useResourceFilters } from "@/components/useResourceFilters"
import { schemaDefaults } from "@/lib/schemaDefaults"
import { getDottedValue } from "@/lib/renderers"
import {
  headerSort,
  loadTablePrefs,
  PAGE_SIZES,
  parseSort,
  saveTablePrefs,
  sortOption,
  visibleColumns,
  type TablePrefs,
} from "@/lib/tablePrefs"
import { ResourceDetail } from "./ResourceDetail"

interface Row {
  row: unknown
  /** In the type the bot sent it; missing when the schema points nowhere. */
  id: unknown
  key: string
}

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
  const [opened, setOpened] = useState<Row | null>(null)
  const [createOpen, setCreateOpen] = useState(false)
  const [editing, setEditing] = useState<{
    rowId: string
    row: unknown
  } | null>(null)

  const rowActions = resource.row_actions ?? []
  const canEdit = !!resource.update && canWrite
  const bulkActions = canWrite ? (resource.bulk_actions ?? []) : []
  const related = resource.related ?? []
  const hasRowActions = related.length > 0 || rowActions.length > 0 || canEdit

  // Cursor pagination: a stack of cursors, one per visited page. Index 0 is the
  // first page (empty cursor). Next pushes the server's next_cursor; Prev pops.
  const [pageStack, setPageStack] = useState<string[]>([""])
  const cursor = pageStack[pageStack.length - 1]
  const paginated = resource.request.pagination === "cursor"

  // View preferences. The workspace remounts this page per resource, so reading
  // storage once is enough.
  const [prefs, setPrefs] = useState(() => loadTablePrefs(botId, resource.id))
  const updatePrefs = (next: TablePrefs) => {
    setPrefs(next)
    saveTablePrefs(botId, resource.id, next)
  }

  const sortFilter = headerSort(resource.filters, resource.columns)
  const searchFilter = findSearch(resource.filters, sortFilter)

  // Any filter change resets pagination back to the first page.
  const setFilters = (changes: Record<string, string>) => {
    setPageStack([""])
    setFilterValues((prev) =>
      Object.fromEntries(
        Object.entries({ ...prev, ...changes }).filter(([, v]) => v !== "")
      )
    )
  }
  const { filters, dialog: filterDialog } = useResourceFilters(
    resource.filters.filter((f) => f !== sortFilter && f !== searchFilter),
    filterValues,
    (param, value) => setFilters({ [param]: value })
  )
  // The choices, which are part of the table's query.
  const choices = filters.filter((f) => f.type !== "custom").map((f) => f.id)

  const query = useQuery({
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
  const { data, isLoading, isError, isPlaceholderData, refetch } = query

  const rawRows = getDottedValue(data, resource.rows_path)
  const rows = useMemo(
    () =>
      (Array.isArray(rawRows) ? rawRows : []).map((row: unknown, i): Row => {
        const id = getDottedValue(row, resource.row_id_path)
        return { row, id, key: id != null ? String(id) : `row-${i}` }
      }),
    [rawRows, resource.row_id_path]
  )
  // Without pages, all rows are on the first one.
  const pageSize = paginated
    ? (prefs.pageSize ?? resource.request.default_limit ?? 50)
    : Math.max(1, rows.length)
  const hasRowsPathError =
    !isLoading && !isError && data != null && !Array.isArray(rawRows)
  const hasFailed = isError || hasRowsPathError

  const nextCursor = paginated
    ? (data as { next_cursor?: string } | undefined)?.next_cursor || null
    : null

  const changeQuery = (next: DataTableQuery) => {
    if (paginated && next.pageSize !== pageSize)
      updatePrefs({ ...prefs, pageSize: next.pageSize })
    if (next.page === pageStack.length + 1) {
      // While another page loads, this cursor still belongs to the one before.
      if (nextCursor && !isPlaceholderData)
        setPageStack([...pageStack, nextCursor])
      return
    }
    // A cursor belongs to the page size and the filters it was issued for.
    // Going back to page 1 is the same as starting over.
    if (next.page > 1) return setPageStack(pageStack.slice(0, next.page))
    setFilters({
      ...(searchFilter && { [searchFilter.param]: next.search }),
      ...(sortFilter && {
        [sortFilter.param]: sortOption(sortFilter.options ?? [], next.sort),
      }),
      ...Object.fromEntries(
        choices.map((param) => [param, next.filters[param]?.[0] ?? ""])
      ),
    })
  }

  const columns = resource.columns.map((col): DataTableColumn<Row> => ({
    id: col.path,
    header: col.title,
    cell: ({ row }) => (
      <CellRenderer render={col.render} value={getDottedValue(row, col.path)} />
    ),
    sortable: !!sortFilter?.options?.some(
      (o) => o === `${col.path}:asc` || o === `${col.path}:desc`
    ),
    numeric: isNumeric(col),
  }))
  const shown = visibleColumns(resource.columns, prefs.hidden)

  const action = useAction(botId, () => refetch())
  const exportRows = useExport(botId, resource, shown, filterValues)

  const req = resource.request
  const subtitle = [
    "Schema resource",
    `${req.method.toUpperCase()} ${req.path}`,
    paginated ? `${pageSize} per page` : null,
  ]
    .filter(Boolean)
    .join(" · ")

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

      {isError && (
        <ErrorNotice
          title={`Could not load ${resource.title}`}
          error={query.error}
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

      <DataTable
        label={resource.title}
        data={rows}
        columns={columns}
        getRowId={(r) => r.key}
        getRowLabel={(r) => r.key}
        renderItem={(r) => listItem(shown, r)}
        searchable={!!searchFilter}
        searchDelay={250}
        filters={filters}
        query={{
          search: searchFilter ? (filterValues[searchFilter.param] ?? "") : "",
          filters: Object.fromEntries(
            choices
              .filter((param) => filterValues[param])
              .map((param) => [param, [filterValues[param]!]])
          ),
          sort: sortFilter
            ? parseSort(filterValues[sortFilter.param] ?? "")
            : null,
          page: pageStack.length,
          pageSize,
        }}
        onQueryChange={changeQuery}
        {...(paginated
          ? {
              cursor: {
                hasPrevious: pageStack.length > 1,
                hasNext: !!nextCursor,
              },
            }
          : { rowCount: rows.length })}
        pageSizes={
          paginated
            ? [...new Set([...PAGE_SIZES, pageSize])].sort((a, b) => a - b)
            : [pageSize]
        }
        // A refresh of the same rows happens quietly.
        loading={isLoading || isPlaceholderData}
        hiddenColumns={prefs.hidden}
        onHiddenColumnsChange={(hidden) => updatePrefs({ ...prefs, hidden })}
        onRowOpen={setOpened}
        onExport={(picked) => exportRows(picked && picked.map((r) => r.row))}
        rowActions={
          hasRowActions
            ? ({ row, id }) => {
                const links = relatedLinks(related, row)
                const canAct = id != null
                return (
                  <>
                    {links.map((link) => (
                      <DropdownMenuItem
                        key={link.title}
                        onSelect={() =>
                          onOpenResource(link.resource_id, link.filters)
                        }
                      >
                        {link.title}
                      </DropdownMenuItem>
                    ))}
                    {links.length > 0 && (canEdit || rowActions.length > 0) && (
                      <DropdownMenuSeparator />
                    )}
                    {canEdit && (
                      <DropdownMenuItem
                        disabled={!canAct}
                        onSelect={() => setEditing({ rowId: String(id), row })}
                      >
                        {resource.update?.label || "Edit"}
                      </DropdownMenuItem>
                    )}
                    {rowActions.map((act) => (
                      <DropdownMenuItem
                        key={act.id}
                        variant={act.confirm ? "destructive" : "default"}
                        disabled={!canWrite || !canAct}
                        onSelect={() =>
                          action.start({
                            action: act,
                            resourceId: resource.id,
                            rowId: String(id),
                          })
                        }
                      >
                        {act.title}
                      </DropdownMenuItem>
                    ))}
                    {links.length === 0 &&
                      !canEdit &&
                      rowActions.length === 0 && (
                        <DropdownMenuItem disabled>
                          No related records
                        </DropdownMenuItem>
                      )}
                  </>
                )
              }
            : undefined
        }
        bulkActions={
          bulkActions.length > 0
            ? (picked, clear) =>
                bulkActions.map((act) => (
                  <ActionButton
                    key={act.id}
                    botId={botId}
                    action={act}
                    resourceId={resource.id}
                    // Each id in the type the bot sent it.
                    bulkIds={picked.flatMap((r) => r.id ?? [])}
                    variant="default"
                    onDone={clear}
                  />
                ))
            : undefined
        }
        labels={{
          search: searchFilter && searchLabel(searchFilter.title),
          export: "Export CSV",
          ...(hasFailed
            ? {
                emptyTitle: "No rows to show",
                noResultsTitle: "No rows to show",
                noResultsDescription: "They could not be loaded.",
              }
            : {
                emptyTitle: `No ${resource.title.toLowerCase()} found`,
                emptyDescription: "No items have been recorded yet.",
                noResultsTitle: `No ${resource.title.toLowerCase()} found`,
                noResultsDescription: "No records matched your active filters.",
              }),
        }}
      />
      {filterDialog}
      {action.dialog}

      <ResourceDetail
        botId={botId}
        resource={resource}
        target={opened}
        onClose={() => setOpened(null)}
        onChanged={() => refetch()}
        onOpenResource={onOpenResource}
        onEdit={
          canEdit
            ? (rowId, row) => {
                setOpened(null)
                setEditing({ rowId, row })
              }
            : undefined
        }
      />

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

/** Lines up with the end, so the digits can be compared. */
const isNumeric = (col: SchemaColumn) =>
  ["bytes", "duration_ms", "money"].includes(col.render)

/** The free text filter that gets the search field of the table. */
function findSearch(filters: SchemaFilter[], sort?: SchemaFilter) {
  const texts = filters.filter(
    (f) =>
      f !== sort &&
      !f.options?.length &&
      !f["x-options-from"] &&
      f.type !== "date" &&
      f.type !== "audience"
  )
  return texts.find((f) => /^(q|query|search)$/i.test(f.param)) ?? texts[0]
}

const searchLabel = (title: string) =>
  /^search\b/i.test(title) ? title : `Search ${title.toLowerCase()}`

/** What reads well in the small line of a phone; a press shows the rest. */
const isWords = (col: SchemaColumn) =>
  ["text", "user_id", "datetime", "relative_time"].includes(col.render)

/** A row on a phone: the first column with some words under it, and at the end
 * a number and a badge. */
function listItem(columns: SchemaColumn[], { row }: Row): DataTableItem {
  const [first, ...others] = columns
  const valueOf = (col: SchemaColumn) => getDottedValue(row, col.path)
  const filled = others.filter((col) => (valueOf(col) ?? "") !== "")
  const number = filled.find(isNumeric)
  const badge = filled.find((col) => col.render === "badge")
  const cell = (col: SchemaColumn, render = col.render) => (
    <CellRenderer render={render} value={valueOf(col)} />
  )
  return {
    title: first && cell(first),
    value: number && cell(number),
    detail: badge && cell(badge),
    description: filled.filter(isWords).map((col, i) => (
      <Fragment key={col.path}>
        {i > 0 && " · "}
        {/* A number alone says nothing. */}
        {typeof valueOf(col) === "number" &&
          col.render === "text" &&
          `${col.title} `}
        {/* Its button would be in the way of the press on the row. */}
        {cell(col, col.render === "user_id" ? "text" : undefined)}
      </Fragment>
    )),
  }
}

/** Rows one export may hold, so a huge table can't run on unnoticed. */
const MAX_EXPORT = 10_000

/** Saves the picked rows, or every page of the filtered table, as CSV. */
function useExport(
  botId: string,
  resource: SchemaResource,
  columns: SchemaColumn[],
  filters: Record<string, string>
) {
  const run = useMutation({
    mutationFn: async (picked: unknown[] | null) => {
      if (picked) return { rows: picked, truncated: false }
      toast.loading(`Exporting ${resource.title}…`, { id: EXPORT_TOAST })
      return fetchAllRows(botId, resource, filters, MAX_EXPORT)
    },
    onSuccess: ({ rows, truncated }) => {
      const day = new Date().toISOString().slice(0, 10)
      downloadCsv(`${resource.id}-${day}.csv`, toCsv(columns, rows))
      toast[truncated ? "warning" : "success"](
        `Exported ${rows.length.toLocaleString()} rows`,
        {
          id: EXPORT_TOAST,
          description: truncated
            ? "The table has more rows than one export holds. Narrow the filters to get the rest."
            : undefined,
        }
      )
    },
    onError: (e) => {
      toast.error(`Could not export ${resource.title}`, {
        id: EXPORT_TOAST,
        description: errorText(e),
      })
    },
  })
  return (picked: unknown[] | null) => {
    if (!run.isPending) run.mutate(picked)
  }
}
const EXPORT_TOAST = "export"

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
