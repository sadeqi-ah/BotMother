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
  type?: string
}

export interface SchemaDetail {
  method: string
  path: string
}

// JSON-Schema subset the panel renders as a form (structural only; the bot is
// the authority on domain meaning). Only these field shapes are supported.
export interface SchemaProperty {
  type?: "string" | "number" | "integer" | "boolean" | "array"
  title?: string
  description?: string
  format?: string // "secret" masks input; other formats are hints only
  enum?: string[]
  default?: unknown
  items?: { enum?: string[] }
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
}

export interface SchemaWrite {
  method: string
  path: string
  label?: string
  input_schema?: JSONSchemaObject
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
  settings_schema?: JSONSchemaObject
  events?: SchemaEventDecl[]
  dashboard?: SchemaDashboardCard[]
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
