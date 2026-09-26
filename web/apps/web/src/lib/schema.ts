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

export interface SchemaRequest {
  method: string
  path: string
  pagination: "cursor" | "none"
  default_limit?: number
}

export interface SchemaResource {
  id: string
  title: string
  role?: string
  request: SchemaRequest
  rows_path: string
  row_id_path: string
  columns: SchemaColumn[]
  filters: SchemaFilter[]
  detail?: SchemaDetail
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
  events?: SchemaEventDecl[]
  dashboard?: SchemaDashboardCard[]
}

export interface BotDetailResponse {
  bot: {
    id: string
    name: string
    status: string
    base_url: string
    created_at: string
  }
  schema: SchemaDocument | null
  schema_id: string | null
}
