// TypeScript interfaces matching panel/internal/schema/schema.go

export interface SchemaColumn {
  path: string
  title: string
  render: string
}

export interface SchemaFilter {
  param: string
  title: string
  options?: string[]
  /** "date" (YYYY-MM-DD), "audience", "select" (with x-options-from); anything
   * else is a search box. */
  type?: string
  "x-options-from"?: OptionsFrom
}

export interface SchemaDetail {
  method: string
  path: string
}

// JSON-Schema subset the panel renders as a form (structural only; the bot is
// the authority on domain meaning). Only these field shapes are supported.
export interface SchemaProperty {
  type?: "string" | "number" | "integer" | "boolean" | "array" | "object"
  title?: string
  description?: string
  format?: string // "secret" masks input, "date-time", "textarea" and "audience" pick a widget; others are ignored
  enum?: string[]
  default?: unknown
  items?: { type?: string; enum?: string[] }
  "x-options-from"?: OptionsFrom
  /** On a secret field: whether a value is stored. The value never leaves the
   * bot; blank keeps it and null clears it. */
  "x-secret-set"?: boolean
  /** Clearing the field in an edit form sends null ("remove it"). */
  nullable?: boolean
}

// Fills a field's choices from the rows of another declared resource.
export interface OptionsFrom {
  resource_id: string
  value: string
  label: string
}

export interface SchemaUserProfile {
  resource_id: string
  name?: string
  username?: string
  photo?: string
  bio?: string
  fields?: SchemaColumn[] | null
}

export interface AudienceField {
  field: string
  title: string
  type: "number" | "enum"
  options?: string[] | null
  "x-options-from"?: OptionsFrom
}

export interface AudienceRule {
  field: string
  op: "gte" | "lte" | "eq" | "neq"
  value: string | number
}

export interface Conditions {
  match: "all" | "any"
  rules: AudienceRule[]
}

export interface SchemaAudience {
  resource_id: string
  param: string
  count_path?: string
  fields: AudienceField[]
  presets?: { title: string; conditions: Conditions }[] | null
}

export interface JSONSchemaObject {
  type?: "object"
  properties?: Record<string, SchemaProperty>
  required?: string[]
}

// A row/global action or a create/update mutation, all sharing an optional
// input_schema the form renders.
export interface SchemaAction {
  id: string
  title: string
  method: string
  path: string
  confirm?: boolean
  input_schema?: JSONSchemaObject
  /** Bulk actions: the body key that receives the picked row ids. */
  ids_param?: string
}

export interface SchemaWrite {
  method: string
  path: string
  label?: string
  input_schema?: JSONSchemaObject
  /** Path in the row to a JSON Schema of its own, instead of input_schema. */
  input_schema_path?: string
}

/** A link from a row to another resource, filtered by a value of the row. */
export interface SchemaRelated {
  title: string
  resource_id: string
  param: string
  value_path: string
}

/** An overview chart; the bot computes every point. */
export interface SchemaChart {
  id: string
  title: string
  path: string
  kind: "daily" | "category"
  render?: string
}

export interface SchemaRequest {
  method: string
  path: string
  pagination: "cursor" | "none"
  default_limit?: number
}

export interface SchemaResource {
  id: string
  title: string
  icon?: string // optional Hugeicons export name; unknown/absent → default icon
  role?: string
  request: SchemaRequest
  rows_path: string
  row_id_path: string
  columns: SchemaColumn[]
  filters: SchemaFilter[]
  detail?: SchemaDetail
  row_actions?: SchemaAction[]
  bulk_actions?: SchemaAction[] | null
  related?: SchemaRelated[] | null
  create?: SchemaWrite
  update?: SchemaWrite
}

export interface SchemaEventDecl {
  type: string
  title: string
}

export interface SchemaDashboardCard {
  title: string
  source: string // "events" | "resource"
  event_type?: string
  window_days?: number
  resource_id?: string
  field_path?: string
  render?: string
}

export interface SchemaDocument {
  schema_version: number
  bot_id: string
  name: string
  version: string
  base_url: string
  update_delivery: string
  config_delivery: string
  resources: SchemaResource[]
  global_actions?: SchemaAction[]
  user_profile?: SchemaUserProfile | null
  audience?: SchemaAudience | null
  settings_schema?: JSONSchemaObject
  events?: SchemaEventDecl[]
  dashboard?: SchemaDashboardCard[]
  charts?: SchemaChart[] | null
  /** The bot serves the chat endpoints under this path. */
  chat?: { path: string; title?: string } | null
}

export interface BotDetailResponse {
  bot: {
    id: string
    name: string
    status: string
    base_url: string
    icon: string
    created_at: string
  }
  schema: SchemaDocument | null
  schema_id: string | null
  rotating: boolean
}
