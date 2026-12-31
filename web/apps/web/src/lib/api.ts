// Thin fetch wrapper for the panel admin API. Sends the CSRF token on mutating
// requests (decision L10) and always includes credentials so the session
// cookie rides along. Same-origin only — no CORS (decision L13).

export class ApiError extends Error {
  code: string
  status: number
  retryable: boolean
  constructor(
    status: number,
    code: string,
    message: string,
    retryable: boolean
  ) {
    super(message)
    this.status = status
    this.code = code
    this.retryable = retryable
  }
}

function csrfToken(): string {
  const m = document.cookie.match(/(?:^|;\s*)botmother_csrf=([^;]+)/)
  return m ? decodeURIComponent(m[1]) : ""
}

async function request<T>(
  method: string,
  path: string,
  body?: unknown,
  extra?: Record<string, string>
): Promise<T> {
  const headers: Record<string, string> = { ...extra }
  const opts: RequestInit = { method, credentials: "same-origin", headers }

  if (body !== undefined) {
    headers["Content-Type"] = "application/json"
    opts.body = JSON.stringify(body)
  }
  if (method !== "GET" && method !== "HEAD") {
    headers["X-CSRF-Token"] = csrfToken()
  }

  const res = await fetch(path, opts)
  if (!res.ok) {
    let code = "error"
    let message = res.statusText
    let retryable = false
    try {
      const j = await res.json()
      if (j?.error) {
        code = j.error.code ?? code
        message = j.error.message ?? message
        retryable = !!j.error.retryable
      }
    } catch {
      // non-JSON error body; keep defaults
    }
    throw new ApiError(res.status, code, message, retryable)
  }
  if (res.status === 204) return undefined as T
  return (await res.json()) as T
}

export const api = {
  get: <T>(path: string) => request<T>("GET", path),
  post: <T>(path: string, body?: unknown) => request<T>("POST", path, body),
  put: <T>(path: string, body?: unknown) => request<T>("PUT", path, body),
  patch: <T>(path: string, body?: unknown) => request<T>("PATCH", path, body),
  /** A write the panel forwards to a bot: carries the idempotency key. */
  write: <T>(
    method: "POST" | "PATCH",
    path: string,
    body: unknown,
    idemKey: string
  ) => request<T>(method, path, body, { "X-Idempotency-Key": idemKey }),
  del: <T>(path: string) => request<T>("DELETE", path),
}

// ---- bot lifecycle (M2) --------------------------------------------------

export type SchemaSource = "remote" | "local" | "remote_with_override"

export interface RegisteredBot {
  id: string
  name: string
  status: string
  secret: string // shown once
}

export interface ValidationIssue {
  pointer: string
  message: string
}

export interface StagedSchema {
  schema_id: string
  version: number
  hash: string
  source: string
  valid: boolean
  validation: {
    errors: ValidationIssue[] | null
    warnings: ValidationIssue[] | null
  }
}

/** The schema staged last, as it is after a reload. */
export interface SavedSchema extends StagedSchema {
  dry_run_ok: boolean
}

export interface ConnectionResult {
  reachable: boolean
  status?: number
  health?: unknown
  error?: string
}

export interface DryRunResource {
  id: string
  reached: boolean
  rows_ok: boolean
  row_count: number
  error?: string
}

export interface DryRunResult {
  ok: boolean
  resources: DryRunResource[]
}

export interface SavedAudience {
  id: string
  name: string
  conditions: import("./schema").Conditions
  created_at: string
}

export const bots = {
  register: (body: {
    name: string
    base_url: string
    schema_source: SchemaSource
    icon?: string
  }) => api.post<RegisteredBot>("/admin/bots", body),
  list: () => api.get<BotSummary[]>("/admin/bots"),
  updateProfile: (id: string, body: { name: string; icon: string }) =>
    api.patch<BotSummary>(`/admin/bots/${id}`, body),
  updateBaseURL: (id: string, baseURL: string) =>
    api.put<BotSummary>(`/admin/bots/${id}/base-url`, { base_url: baseURL }),
  /** Makes a new HMAC secret. It is returned once and never again. */
  rotateSecret: (id: string) =>
    api.post<{ secret: string }>(`/admin/bots/${id}/rotate-secret`),
  testConnection: (id: string) =>
    api.post<ConnectionResult>(`/admin/bots/${id}/test-connection`),
  stageSchema: (id: string, document?: unknown) =>
    api.post<StagedSchema>(
      `/admin/bots/${id}/schema`,
      document ? { document } : {}
    ),
  stagedSchema: (id: string) =>
    api.get<SavedSchema | null>(`/admin/bots/${id}/schema`),
  dryRun: (id: string, schemaId: string) =>
    api.post<DryRunResult>(`/admin/bots/${id}/schema/${schemaId}/dry-run`),
  activate: (id: string, schemaId: string) =>
    api.post<{ status: string; active_schema_id: string }>(
      `/admin/bots/${id}/schema/${schemaId}/activate`
    ),
  setStatus: (id: string, status: string) =>
    api.post<{ status: string }>(`/admin/bots/${id}/status`, { status }),
  remove: (id: string) => api.del<void>(`/admin/bots/${id}`),
  get: (id: string) =>
    api.get<import("./schema").BotDetailResponse>(`/admin/bots/${id}`),
  getResource: (
    botId: string,
    resourceId: string,
    params?: Record<string, string>
  ) => {
    const q = new URLSearchParams(params).toString()
    const path = `/admin/bots/${botId}/resources/${resourceId}${q ? `?${q}` : ""}`
    return api.get<unknown>(path)
  },
  getResourceDetail: (botId: string, resourceId: string, rowId: string) =>
    api.get<unknown>(
      `/admin/bots/${botId}/resources/${resourceId}/${encodeURIComponent(rowId)}`
    ),

  getChart: (botId: string, chartId: string, days: number) =>
    api.get<unknown>(`/admin/bots/${botId}/charts/${chartId}?days=${days}`),

  listAudiences: (botId: string) =>
    api.get<{ audiences: SavedAudience[] }>(`/admin/bots/${botId}/audiences`),
  createAudience: (
    botId: string,
    name: string,
    conditions: import("./schema").Conditions
  ) =>
    api.post<SavedAudience>(`/admin/bots/${botId}/audiences`, {
      name,
      conditions,
    }),
  deleteAudience: (botId: string, audienceId: string) =>
    api.del<void>(`/admin/bots/${botId}/audiences/${audienceId}`),

  // ---- M5 writes ---------------------------------------------------------
  // Every write carries an idempotency key (see lib/idempotency.ts).
  runRowAction: (
    botId: string,
    resourceId: string,
    actionId: string,
    rowId: string,
    body: unknown,
    idemKey: string
  ) =>
    api.write<unknown>(
      "POST",
      `/admin/bots/${botId}/resources/${resourceId}/actions/${actionId}?row_id=${encodeURIComponent(rowId)}`,
      body ?? {},
      idemKey
    ),
  runBulkAction: (
    botId: string,
    resourceId: string,
    actionId: string,
    body: unknown,
    idemKey: string
  ) =>
    api.write<unknown>(
      "POST",
      `/admin/bots/${botId}/resources/${resourceId}/bulk-actions/${actionId}`,
      body,
      idemKey
    ),
  runGlobalAction: (
    botId: string,
    actionId: string,
    body: unknown,
    idemKey: string
  ) =>
    api.write<unknown>(
      "POST",
      `/admin/bots/${botId}/actions/${actionId}`,
      body ?? {},
      idemKey
    ),
  createRow: (
    botId: string,
    resourceId: string,
    body: unknown,
    idemKey: string
  ) =>
    api.write<unknown>(
      "POST",
      `/admin/bots/${botId}/resources/${resourceId}`,
      body,
      idemKey
    ),
  updateRow: (
    botId: string,
    resourceId: string,
    rowId: string,
    body: unknown,
    idemKey: string
  ) =>
    api.write<unknown>(
      "PATCH",
      `/admin/bots/${botId}/resources/${resourceId}/${encodeURIComponent(rowId)}`,
      body,
      idemKey
    ),
  getSettings: (botId: string) =>
    api.get<SettingsResponse>(`/admin/bots/${botId}/settings`),
  putSettings: (botId: string, values: Record<string, unknown>) =>
    api.put<SettingsResponse>(`/admin/bots/${botId}/settings`, values),
  audit: (botId: string, limit?: number) =>
    api.get<AuditResponse>(
      `/admin/bots/${botId}/audit${limit ? `?limit=${limit}` : ""}`
    ),
}

const chatPath = (botId: string, peerId?: string) =>
  `/admin/bots/${botId}/chat/conversations${peerId ? `/${encodeURIComponent(peerId)}` : ""}`

type Conversation = import("./chat").Conversation

export const chat = {
  conversations: (botId: string, params: Record<string, string>) =>
    api.get<import("./chat").ConversationPage>(
      `${chatPath(botId)}?${new URLSearchParams(params)}`
    ),
  conversation: (botId: string, peerId: string) =>
    api.get<Conversation>(chatPath(botId, peerId)),
  messages: (botId: string, peerId: string, params: Record<string, string>) =>
    api.get<import("./chat").MessagePage>(
      `${chatPath(botId, peerId)}/messages?${new URLSearchParams(params)}`
    ),
  send: (
    botId: string,
    peerId: string,
    body: { text: string; reply_to?: string },
    idemKey: string
  ) =>
    api.write<unknown>(
      "POST",
      `${chatPath(botId, peerId)}/messages`,
      body,
      idemKey
    ),
  markRead: (botId: string, peerId: string, upTo: string) =>
    api.post<unknown>(`${chatPath(botId, peerId)}/read`, { up_to: upTo }),
  deleteMessages: (botId: string, peerId: string, ids: string[]) =>
    api.post<unknown>(`${chatPath(botId, peerId)}/messages/delete`, { ids }),
  deleteConversation: (botId: string, peerId: string) =>
    api.post<unknown>(`${chatPath(botId, peerId)}/delete`, {}),
  fileUrl: (botId: string, fileId: string) =>
    `/admin/bots/${botId}/chat/files/${encodeURIComponent(fileId)}`,
}

export interface SettingsResponse {
  values: Record<string, unknown>
  config_version: number
  updated_at?: string
  /** Secret fields with a stored value; their values are never returned. */
  secrets_set?: string[]
}

export interface AuditEntry {
  id: string
  action: string
  target: string
  bot_id?: string
  actor_user_id?: string
  request?: unknown
  result?: unknown
  created_at: string
}

export interface AuditResponse {
  entries: AuditEntry[]
}

export interface Me {
  user_id: string
  email: string
  name: string
  tenant_id: string
  role: "owner" | "operator" | "viewer"
}

export interface BotSummary {
  id: string
  name: string
  status: string
  base_url: string
  icon: string
  created_at: string
}

// ---- events & observability (M4) ----------------------------------------

export interface EventItem {
  id: string
  type: string
  occurred_at: string
  received_at: string
  telegram_user_id?: number
  correlation_id?: string
  payload: unknown
  time_suspicious: boolean
}

export interface EventsPage {
  events: EventItem[]
  next_cursor?: string
}

export interface RollupItem {
  type: string
  day: string
  count: number
}

export interface RollupsResponse {
  rollups: RollupItem[]
  window_days: number
}

export interface FleetNode {
  node_id: string
  role: string
  region: string
  active_jobs: number
  capacity: number
  version: string
  last_seen_at: string
  stale: boolean
}

export interface FleetBot {
  id: string
  name: string
  status: string
  health: "ok" | "degraded" | "down" | "unknown"
  problems?: string[] // what the bot itself says is wrong
  last_seen_at?: string
  nodes: FleetNode[]
  stale_nodes: number
}

export interface FleetResponse {
  bots: FleetBot[]
}

export const observability = {
  events: (
    botId: string,
    params?: { type?: string; cursor?: string; limit?: number }
  ) => {
    const q = new URLSearchParams()
    if (params?.type) q.set("type", params.type)
    if (params?.cursor) q.set("cursor", params.cursor)
    if (params?.limit) q.set("limit", String(params.limit))
    const qs = q.toString()
    return api.get<EventsPage>(
      `/admin/bots/${botId}/events${qs ? `?${qs}` : ""}`
    )
  },
  rollups: (botId: string, windowDays?: number) => {
    const qs = windowDays ? `?window_days=${windowDays}` : ""
    return api.get<RollupsResponse>(`/admin/bots/${botId}/events/rollups${qs}`)
  },
  fleet: () => api.get<FleetResponse>("/admin/fleet"),
}

// ---- members, tenants, tenant audit (L34–L36) ----------------------------

export type Role = Me["role"]

export interface Member {
  user_id: string
  email: string
  name: string
  role: Role
  created_at: string
}

export interface TenantSummary {
  tenant_id: string
  name: string
  slug: string
  role: Role
  active: boolean
}

export const members = {
  list: () => api.get<{ members: Member[] }>("/admin/members"),
  add: (body: { email: string; name: string; role: Role; password: string }) =>
    api.post<Member>("/admin/members", body),
  setRole: (userId: string, role: Role) =>
    api.patch<{ role: Role }>(`/admin/members/${userId}`, { role }),
  remove: (userId: string) =>
    api.del<{ ok: boolean }>(`/admin/members/${userId}`),
}

export const account = {
  changePassword: (current_password: string, new_password: string) =>
    api.post<{ ok: boolean }>("/admin/me/password", {
      current_password,
      new_password,
    }),
  tenants: () => api.get<{ tenants: TenantSummary[] }>("/admin/tenants"),
  switchTenant: (tenant_id: string) =>
    api.post<{ tenant_id: string; role: Role }>("/admin/session/tenant", {
      tenant_id,
    }),
}

export const tenantAudit = {
  list: (limit?: number) =>
    api.get<AuditResponse>(`/admin/audit${limit ? `?limit=${limit}` : ""}`),
}
