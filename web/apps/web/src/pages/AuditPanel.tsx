import { Fragment, useMemo, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { HugeiconsIcon } from "@hugeicons/react"
import { ArrowDown01Icon } from "@hugeicons/core-free-icons"

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select"

import { bots, type AuditEntry } from "@/lib/api"
import { useActorNames } from "@/lib/useActorNames"
import { stamp } from "@/lib/time"
import { EmptyCard, ErrorCard, PageHeader, Pager, SkeletonRows, Tag } from "@/components/ton/ui"

const PAGE = 20
const ALL = "__all__"

// actionTone colours an audit action so destructive writes stand out.
function actionTone(action: string): "red" | "amber" | "blue" {
  if (/(delete|remove|ban|refund|deactivate|revoke)/.test(action)) return "red"
  if (/^(config|schema|secret|status)\b/.test(action) || action.includes("rotate")) return "amber"
  return "blue"
}

function json(v: unknown) {
  return v == null ? "—" : JSON.stringify(v, null, 2)
}

interface AuditTableProps {
  entries: AuditEntry[] | undefined
  isLoading: boolean
  error: unknown
  emptyText: string
  actorNames: Map<string, string>
  // When given, the table adds a Bot column (tenant-wide audit).
  botNames?: Map<string, string>
}

// AuditTable renders an audit trail with client-side Action / Actor filters,
// expandable rows (request + result) and paging. Shared by the per-bot panel
// and the workspace-wide /audit page so both read the same way.
export function AuditTable({ entries, isLoading, error, emptyText, actorNames, botNames }: AuditTableProps) {
  const [action, setAction] = useState("")
  const [actor, setActor] = useState("")
  const [open, setOpen] = useState<string | null>(null)
  const [page, setPage] = useState(0)

  const all = useMemo(() => entries ?? [], [entries])
  const actorOf = (e: AuditEntry) =>
    e.actor_user_id ? (actorNames.get(e.actor_user_id) ?? "Former member") : "System"

  const actions = useMemo(() => [...new Set(all.map((e) => e.action))].sort(), [all])
  const actors = useMemo(
    () => [...new Set(all.map((e) => (e.actor_user_id ? (actorNames.get(e.actor_user_id) ?? "Former member") : "System")))].sort(),
    [all, actorNames]
  )

  const rows = all.filter((e) => (!action || e.action === action) && (!actor || actorOf(e) === actor))
  const pages = Math.max(1, Math.ceil(rows.length / PAGE))
  const cur = Math.min(page, pages - 1)
  const shown = rows.slice(cur * PAGE, cur * PAGE + PAGE)
  const cols = 6 + (botNames ? 1 : 0)

  const filter = (title: string, value: string, options: string[], set: (v: string) => void) => (
    <Select
      value={value || ALL}
      onValueChange={(v) => {
        set(v === ALL ? "" : String(v))
        setPage(0)
      }}
    >
      <SelectTrigger className="ton-pill" data-active={!!value} aria-label={title}>
        <SelectValue>{(v) => `${title}: ${v === ALL || v == null ? "All" : String(v)}`}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>All</SelectItem>
        {options.map((o) => (
          <SelectItem key={o} value={o}>
            {o}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )

  if (isLoading) return <SkeletonRows rows={8} />
  if (error) return <ErrorCard title="Could not load audit log" error={error} />
  if (all.length === 0) return <EmptyCard title="No audit entries">{emptyText}</EmptyCard>

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        {filter("Action", action, actions, setAction)}
        {filter("Actor", actor, actors, setActor)}
        {(action || actor) && (
          <button
            type="button"
            className="ton-link"
            onClick={() => {
              setAction("")
              setActor("")
              setPage(0)
            }}
          >
            Clear
          </button>
        )}
      </div>

      {rows.length === 0 ? (
        <EmptyCard title="No matching entries">No audit entries match these filters.</EmptyCard>
      ) : (
        <div className="ton-card ton-scroll overflow-x-auto">
          <table className="ton-table">
            <thead>
              <tr>
                <th>When</th>
                <th>Action</th>
                {botNames && <th>Bot</th>}
                <th>Actor</th>
                <th>Target</th>
                <th>Request</th>
                <th className="w-8" aria-hidden />
              </tr>
            </thead>
            <tbody>
              {shown.map((e) => {
                const isOpen = open === e.id
                const who = actorOf(e)
                const target =
                  (e.action.startsWith("member.") || e.action.startsWith("user.")) && actorNames.get(e.target)
                    ? actorNames.get(e.target)
                    : e.target
                return (
                  <Fragment key={e.id}>
                    <tr
                      data-clickable
                      data-open={isOpen}
                      aria-expanded={isOpen}
                      onClick={() => setOpen(isOpen ? null : e.id)}
                    >
                      <td className="text-[var(--ton-text-2)] tabular-nums">{stamp(e.created_at)}</td>
                      <td>
                        <Tag tone={actionTone(e.action)}>{e.action}</Tag>
                      </td>
                      {botNames && (
                        <td>
                          {e.bot_id ? (
                            (botNames.get(e.bot_id) ?? <span className="text-[var(--ton-text-3)]">deleted bot</span>)
                          ) : (
                            <span className="text-[var(--ton-text-3)]">—</span>
                          )}
                        </td>
                      )}
                      <td>
                        <span className="flex items-center gap-2">
                          <span className="ton-avatar !size-6 !text-[11px]" data-tone="neutral">
                            {who.charAt(0).toUpperCase()}
                          </span>
                          {who}
                        </span>
                      </td>
                      <td className="max-w-[220px] truncate">{target}</td>
                      <td className="max-w-[260px]">
                        <code className="ton-mono block truncate text-xs text-[var(--ton-text-2)]">
                          {e.request != null ? JSON.stringify(e.request) : "—"}
                        </code>
                      </td>
                      <td>
                        <HugeiconsIcon
                          icon={ArrowDown01Icon}
                          className="ton-unfold size-4 text-[var(--ton-text-3)]"
                          style={{ transform: isOpen ? "rotate(180deg)" : undefined }}
                        />
                      </td>
                    </tr>
                    {isOpen && (
                      <tr data-open className="t-fade">
                        <td colSpan={cols} className="!h-auto !border-t-0 pb-3 whitespace-normal">
                          <div className="grid gap-2.5 md:grid-cols-2">
                            <div className="flex min-w-0 flex-col gap-1.5">
                              <span className="text-xs text-[var(--ton-text-2)]">Request</span>
                              <pre className="ton-code">{json(e.request)}</pre>
                            </div>
                            <div className="flex min-w-0 flex-col gap-1.5">
                              <span className="text-xs text-[var(--ton-text-2)]">Result</span>
                              <pre className="ton-code">{json(e.result)}</pre>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      <Pager
        page={cur + 1}
        canPrev={cur > 0}
        canNext={cur < pages - 1}
        onPrev={() => setPage(cur - 1)}
        onNext={() => setPage(cur + 1)}
      />
    </div>
  )
}

// AuditPanel shows one bot's audit trail (writes, actions, config changes).
export function AuditPanel({ botId, botName }: { botId: string; botName: string }) {
  const { data, isLoading, error } = useQuery({
    queryKey: ["audit", botId],
    queryFn: () => bots.audit(botId, 200),
  })
  const actorNames = useActorNames()
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Audit" subtitle={`Every write made through the panel on ${botName} · newest first`} />
      <AuditTable
        entries={data?.entries}
        isLoading={isLoading}
        error={error}
        actorNames={actorNames}
        emptyText="Actions, writes, and config changes for this bot will appear here."
      />
    </div>
  )
}
