import { getDottedValue } from "./renderers.ts"
import type { SchemaRelated } from "./schema"

/** The related resources a row has a value for, with the filters to open them. */
export function relatedLinks(
  related: SchemaRelated[] | null | undefined,
  row: unknown
) {
  return (related ?? []).flatMap((r) => {
    const value = getDottedValue(row, r.value_path)
    if (value == null || value === "") return []
    return { ...r, filters: { [r.param]: String(value) } }
  })
}
