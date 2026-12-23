import { getDottedValue } from "./renderers.ts"
import type { SchemaColumn } from "./schema"

// One CSV cell. Text a spreadsheet would run as a formula gets a leading
// apostrophe: names and messages come from strangers on Telegram.
export function csvCell(v: unknown): string {
  if (v === null || v === undefined) return ""
  let s = typeof v === "object" ? JSON.stringify(v) : String(v)
  if (/^[=+\-@\t\r]/.test(s) && !/^[+-]?\d+(\.\d+)?$/.test(s)) s = `'${s}`
  return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s
}

/** Raw values (not display text) of the given columns, header row first. */
export function toCsv(columns: SchemaColumn[], rows: unknown[]): string {
  return [
    columns.map((c) => csvCell(c.title)),
    ...rows.map((r) => columns.map((c) => csvCell(getDottedValue(r, c.path)))),
  ]
    .map((cells) => cells.join(","))
    .join("\r\n")
}

export function downloadCsv(filename: string, csv: string) {
  // The BOM makes Excel read Persian text as UTF-8.
  const url = URL.createObjectURL(
    new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" })
  )
  const a = document.createElement("a")
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
