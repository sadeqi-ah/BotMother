import type { SchemaAction } from "./schema"

/** A declared action, and what it runs on. */
export interface ActionTarget {
  action: SchemaAction
  // Row actions carry resourceId + rowId; a global action leaves both undefined.
  resourceId?: string
  rowId?: string
  /** Ids of the picked rows, for a bulk action of resourceId. */
  bulkIds?: unknown[]
}

export const hasForm = (action: SchemaAction) =>
  Object.keys(action.input_schema?.properties ?? {}).length > 0
