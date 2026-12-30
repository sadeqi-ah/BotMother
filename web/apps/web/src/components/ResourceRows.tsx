import type { ReactNode } from "react"
import { HugeiconsIcon } from "@hugeicons/react"
import { ArrowRight01Icon } from "@hugeicons/core-free-icons"

import { Button } from "@workspace/ui/components/button"
import { Card } from "@workspace/ui/components/card"
import { Checkbox } from "@workspace/ui/components/checkbox"
import {
  Item,
  ItemContent,
  ItemGroup,
  ItemMedia,
} from "@workspace/ui/components/item"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@workspace/ui/components/table"
import { cn } from "@workspace/ui/lib/utils"

import { getDottedValue } from "@/lib/renderers"
import type { SchemaColumn } from "@/lib/schema"
import { CellRenderer } from "@/components/renderers/CellRenderer"

// The rows of a resource, as a table or, on a phone, as a list. CaratUI's
// DataTable can take the place of this file once it opens rows and takes more
// than one action in them.

interface Row {
  row: unknown
  /** In the type the bot sent it; missing when the schema points nowhere. */
  id: unknown
  key: string
}

export interface RowView {
  columns: SchemaColumn[]
  rows: Row[]
  /** Another page is on its way; the old rows stay until it is there. */
  busy: boolean
  /** "path:asc" or "path:desc", as the bot declares it. */
  sort: string
  sortOptions: string[]
  onSort: (path: string) => void
  /** Rows can be picked when it is given. */
  picked?: Map<string, unknown>
  onPick: (ids: [string, unknown][], on: boolean) => void
  onOpen?: (id: unknown) => void
  renderActions?: (row: Row) => ReactNode
}

/** Lines up with the end, so the digits can be compared. */
const isNumeric = (col: SchemaColumn) =>
  ["bytes", "duration_ms", "money"].includes(col.render)
const busyClasses = "opacity-60 transition-opacity"

export function RowTable(view: RowView) {
  const { columns, rows, picked, onPick, onOpen, renderActions } = view
  const ids = rows
    .filter((r) => r.id != null)
    .map((r): [string, unknown] => [r.key, r.id])
  const pickedHere = ids.filter(([key]) => picked?.has(key)).length

  return (
    <Card>
      <Table className={cn(view.busy && busyClasses)}>
        <TableHeader>
          <TableRow>
            {picked && (
              <TableHead className="w-10">
                <Checkbox
                  size="sm"
                  className="align-middle"
                  aria-label="Select all rows on this page"
                  checked={
                    pickedHere === 0
                      ? false
                      : pickedHere === ids.length || "indeterminate"
                  }
                  onCheckedChange={(on) => onPick(ids, on === true)}
                />
              </TableHead>
            )}
            {columns.map((col) => {
              const [asc, desc] = [`${col.path}:asc`, `${col.path}:desc`]
              const sortable = view.sortOptions.some(
                (o) => o === asc || o === desc
              )
              return (
                <TableHead
                  key={col.path}
                  numeric={isNumeric(col)}
                  sort={
                    view.sort === asc
                      ? "asc"
                      : view.sort === desc
                        ? "desc"
                        : false
                  }
                  onSort={sortable ? () => view.onSort(col.path) : undefined}
                >
                  {col.title}
                </TableHead>
              )
            })}
            {renderActions && <TableHead aria-label="Actions" />}
            {onOpen && <TableHead aria-label="Open" className="w-10" />}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => {
            const canOpen = !!onOpen && r.id != null
            return (
              <TableRow
                key={r.key}
                selected={picked?.has(r.key)}
                className={cn(canOpen && "cursor-pointer")}
                onClick={() => canOpen && onOpen(r.id)}
              >
                {picked && (
                  // The whole cell takes the click, so a near miss does not
                  // open the row.
                  <TableCell onClick={(e) => e.stopPropagation()}>
                    {r.id != null && (
                      <Checkbox
                        size="sm"
                        className="align-middle"
                        aria-label={`Select ${r.key}`}
                        checked={picked.has(r.key)}
                        onCheckedChange={(on) =>
                          onPick([[r.key, r.id]], on === true)
                        }
                      />
                    )}
                  </TableCell>
                )}
                {columns.map((col) => (
                  <TableCell key={col.path} numeric={isNumeric(col)}>
                    <CellRenderer
                      render={col.render}
                      value={getDottedValue(r.row, col.path)}
                    />
                  </TableCell>
                ))}
                {renderActions && (
                  <TableCell onClick={(e) => e.stopPropagation()}>
                    <div className="flex items-center justify-end gap-2">
                      {renderActions(r)}
                    </div>
                  </TableCell>
                )}
                {onOpen && (
                  <TableCell className="text-end">
                    {canOpen && <OpenButton row={r} onOpen={onOpen} />}
                  </TableCell>
                )}
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
    </Card>
  )
}

/** The first column is the title of a row, and the others are named under it. */
export function RowList(view: RowView) {
  const { columns, rows, picked, onPick, onOpen, renderActions } = view
  const [first, ...others] = columns
  return (
    <ItemGroup className={cn(view.busy && busyClasses)}>
      {rows.map((r) => {
        const canOpen = !!onOpen && r.id != null
        const actions = renderActions?.(r)
        return (
          <Item
            key={r.key}
            className={cn("items-start", canOpen && "cursor-pointer")}
            onClick={() => canOpen && onOpen(r.id)}
          >
            {picked && r.id != null && (
              <ItemMedia onClick={(e) => e.stopPropagation()}>
                <Checkbox
                  aria-label={`Select ${r.key}`}
                  checked={picked.has(r.key)}
                  onCheckedChange={(on) => onPick([[r.key, r.id]], on === true)}
                />
              </ItemMedia>
            )}
            <ItemContent className="gap-1.5">
              {first && (
                <span className="flex min-w-0 text-[15px]/5 font-bold">
                  <CellRenderer
                    render={first.render}
                    value={getDottedValue(r.row, first.path)}
                  />
                </span>
              )}
              {others.map((col) => (
                <span
                  key={col.path}
                  className="flex min-w-0 items-center justify-between gap-3 text-[13px]/[18px] font-medium"
                >
                  <span className="shrink-0 text-muted-foreground">
                    {col.title}
                  </span>
                  <span className="min-w-0 truncate text-end">
                    <CellRenderer
                      render={col.render}
                      value={getDottedValue(r.row, col.path)}
                    />
                  </span>
                </span>
              ))}
              {actions && (
                <span
                  className="flex flex-wrap gap-2 pt-1"
                  onClick={(e) => e.stopPropagation()}
                >
                  {actions}
                </span>
              )}
            </ItemContent>
            {canOpen && <OpenButton row={r} onOpen={onOpen} />}
          </Item>
        )
      })}
    </ItemGroup>
  )
}

/** A click anywhere on the row opens it too; this one is for the keyboard. */
function OpenButton({
  row,
  onOpen,
}: {
  row: Row
  onOpen: (id: unknown) => void
}) {
  return (
    <Button
      size="icon-sm"
      variant="ghost"
      aria-label={`Open ${row.key}`}
      onClick={(e) => {
        e.stopPropagation()
        onOpen(row.id)
      }}
    >
      <HugeiconsIcon
        icon={ArrowRight01Icon}
        strokeWidth={2}
        className="rtl:-scale-x-100"
      />
    </Button>
  )
}
