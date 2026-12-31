import type { ReactNode } from "react"

import { cn } from "@workspace/ui/lib/utils"

/**
 * Names and what they mean. The first cell of a row is its name. On phones the
 * cells of a row go under each other, and the head is left out.
 */
export function DocsTable({
  head,
  rows,
  code = false,
  widths,
}: {
  head: string[]
  rows: ReactNode[][]
  /** The names are from the code. */
  code?: boolean
  /** Of the columns, as classes. The last one takes what is left. */
  widths: string[]
}) {
  return (
    <div className="rounded-card bg-card px-5 py-2">
      <table className="type-small w-full border-collapse text-start max-sm:block">
        <thead className="max-sm:hidden">
          <tr>
            {head.map((title, index) => (
              <th
                key={index}
                scope="col"
                className={cn(
                  "type-caption py-2.5 pe-4 text-start font-bold text-muted-foreground",
                  widths[index]
                )}
              >
                {title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="max-sm:block">
          {rows.map(([name, ...cells], index) => (
            <tr
              key={index}
              className="border-t max-sm:flex max-sm:flex-col max-sm:gap-1 max-sm:py-3 max-sm:first:border-t-0"
            >
              <th
                scope="row"
                className={cn(
                  "text-start align-top wrap-anywhere sm:py-[11px] sm:pe-4",
                  code ? "type-code font-normal" : "font-bold"
                )}
              >
                {name}
              </th>
              {cells.map((cell, index) => (
                <td
                  key={index}
                  className="align-top text-pretty text-muted-foreground sm:py-[11px] sm:not-last:pe-4"
                >
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
