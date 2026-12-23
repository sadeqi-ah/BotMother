import { getDottedValue } from "@/lib/renderers"
import type { SchemaRelated } from "@/lib/schema"
import { cn } from "@workspace/ui/lib/utils"

export type OpenResource = (
  resourceId: string,
  filters: Record<string, string>
) => void

/** Links from one row to the rows of other resources that belong to it. */
export function RelatedLinks({
  related,
  row,
  onOpen,
  className,
}: {
  related: SchemaRelated[] | null | undefined
  row: unknown
  onOpen: OpenResource
  className?: string
}) {
  const links = (related ?? [])
    .map((r) => ({ ...r, value: getDottedValue(row, r.value_path) }))
    .filter((r) => r.value != null && r.value !== "")
  if (links.length === 0) return null
  return (
    <nav
      aria-label="Related records"
      className={cn("flex flex-wrap gap-2", className)}
    >
      {links.map((r) => (
        <button
          key={r.title}
          type="button"
          className="ton-pill"
          onClick={(e) => {
            e.stopPropagation()
            onOpen(r.resource_id, { [r.param]: String(r.value) })
          }}
        >
          {r.title}
        </button>
      ))}
    </nav>
  )
}
