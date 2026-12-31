import { relatedLinks } from "@/lib/related"
import type { SchemaRelated } from "@/lib/schema"
import { Button } from "@workspace/ui/components/button"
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
  const links = relatedLinks(related, row)
  if (links.length === 0) return null
  return (
    <nav
      aria-label="Related records"
      className={cn("flex flex-wrap gap-2", className)}
    >
      {links.map((r) => (
        <Button
          key={r.title}
          type="button"
          size="sm"
          variant="secondary"
          onClick={() => onOpen(r.resource_id, r.filters)}
        >
          {r.title}
        </Button>
      ))}
    </nav>
  )
}
