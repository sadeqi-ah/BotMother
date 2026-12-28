import { useState } from "react"
import { Link } from "react-router-dom"
import { useQuery } from "@tanstack/react-query"
import { HugeiconsIcon } from "@hugeicons/react"
import {
  Alert02Icon,
  ArrowDown01Icon,
  CheckmarkCircle02Icon,
  Clock01Icon,
  Refresh01Icon,
  RoboticIcon,
} from "@hugeicons/core-free-icons"

import { cn } from "@workspace/ui/lib/utils"

import { bots as botsApi, observability, type BotSummary, type FleetBot } from "@/lib/api"
import { useIconResolver, type IconData } from "@/lib/icons"
import { lastBot } from "@/lib/lastBot"
import { ago } from "@/lib/time"
import { EmptyCard, ErrorCard, PageHeader, SkeletonRows, Tag, TonButton } from "@/components/ton/ui"

const STATUS_TONE: Record<string, "green" | "amber" | "blue" | "red"> = {
  active: "green",
  paused: "amber",
  pending: "blue",
  archived: "red",
}

const HEALTH: Record<FleetBot["health"], { label: string; tone: "green" | "amber" | "red" } | null> = {
  ok: { label: "Healthy", tone: "green" },
  degraded: { label: "Degraded", tone: "amber" },
  down: { label: "Down", tone: "red" },
  unknown: null, // never fabricate a health state
}

function host(url?: string) {
  if (!url) return ""
  try {
    return new URL(url).host
  } catch {
    return url
  }
}

const needsAttention = (b: FleetBot) => (b.nodes?.length ?? 0) > 0 && (b.health === "degraded" || b.health === "down" || b.stale_nodes > 0)

// Fleet is the workspace-wide node/health overview. Health strings come from
// the panel's poll; they are never fabricated (a failed probe reads
// `down`/`unknown`). Bots that need attention start expanded.
export function Fleet() {
  const q = useQuery({
    queryKey: ["fleet"],
    queryFn: () => observability.fleet(),
    refetchInterval: 30_000,
  })
  const list = useQuery({ queryKey: ["bots"], queryFn: () => botsApi.list() })
  const meta = new Map((list.data ?? []).map((b) => [b.id, b]))

  // User toggles are stored as a flip of the default, so the default (needs
  // attention / last visited) needs no effect once the data arrives.
  const [flipped, setFlipped] = useState<Set<string>>(new Set())
  const last = lastBot()?.id

  const fleet = q.data?.bots ?? []
  const isOpen = (b: FleetBot) => (b.nodes?.length ?? 0) > 0 && (needsAttention(b) || b.id === last) !== flipped.has(b.id)
  const toggle = (id: string) =>
    setFlipped((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })

  // Open bots get their own card; consecutive closed ones share a grouped card.
  const runs: { open: boolean; bots: FleetBot[] }[] = []
  for (const b of fleet) {
    const open = isOpen(b)
    const prev = runs[runs.length - 1]
    if (!open && prev && !prev.open) prev.bots.push(b)
    else runs.push({ open, bots: [b] })
  }

  const healthy = fleet.filter((b) => b.health === "ok").length
  const unhealthy = fleet.filter((b) => b.health === "degraded" || b.health === "down").length
  const stale = fleet.reduce((n, b) => n + b.stale_nodes, 0)

  return (
    <>
      <PageHeader
        title="Fleet"
        subtitle="Every bot in this workspace and its worker nodes · refreshed every 30s"
        actions={
          <TonButton size="s" icon={Refresh01Icon} disabled={q.isFetching} onClick={() => q.refetch()}>
            Refresh
          </TonButton>
        }
      />

      {q.isError && <ErrorCard title="Could not load fleet" error={q.error} onRetry={() => q.refetch()} />}
      {q.isLoading && <SkeletonRows rows={6} height={64} />}

      {!q.isLoading && !q.isError && fleet.length === 0 && (
        <EmptyCard title="No bots">Connect a bot to see it in the fleet.</EmptyCard>
      )}

      {fleet.length > 0 && (
        <>
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <Stat icon={RoboticIcon} value={fleet.length} label="Bots" />
            <Stat icon={CheckmarkCircle02Icon} value={healthy} label="Healthy" />
            <Stat icon={Alert02Icon} value={unhealthy} label="Degraded or down" color={unhealthy ? "var(--ton-warn)" : undefined} />
            <Stat icon={Clock01Icon} value={stale} label="Stale nodes" color={stale ? "var(--ton-down)" : undefined} />
          </div>

          <div className={cn("flex flex-col gap-3", q.isFetching && !q.isLoading && "opacity-80 transition-opacity")}>
            {runs.map((run) => (
              <div key={run.bots[0].id} className="ton-card overflow-hidden">
                {run.bots.map((b, i) => (
                  <FleetRow
                    key={b.id}
                    bot={b}
                    meta={meta.get(b.id)}
                    open={run.open}
                    divider={!run.open && i > 0}
                    onToggle={() => toggle(b.id)}
                  />
                ))}
              </div>
            ))}
          </div>
        </>
      )}
    </>
  )
}

function Stat({ icon, value, label, color }: { icon: IconData; value: number; label: string; color?: string }) {
  return (
    <div className="ton-card flex flex-col gap-3.5 p-3.5">
      <span
        className="flex size-9 items-center justify-center rounded-full bg-[var(--ton-blue-wash)]"
        style={{ color: color ?? "var(--ton-sky)" }}
      >
        <HugeiconsIcon icon={icon} className="size-5" />
      </span>
      <div>
        <div className="t-pop text-[26px] leading-8 font-semibold tabular-nums">{value}</div>
        <div className="mt-0.5 text-xs text-[var(--ton-text-2)]">{label}</div>
      </div>
    </div>
  )
}

function FleetRow({
  bot,
  meta,
  open,
  divider,
  onToggle,
}: {
  bot: FleetBot
  meta?: BotSummary
  open: boolean
  divider: boolean
  onToggle: () => void
}) {
  const nodes = bot.nodes ?? []
  const resolveIcon = useIconResolver([meta?.icon])
  const health = HEALTH[bot.health]
  const active = bot.status === "active"
  const nodeCaption =
    nodes.length === 0
      ? "no nodes yet"
      : `${nodes.length} node${nodes.length === 1 ? "" : "s"}${bot.stale_nodes ? ` · ${bot.stale_nodes} stale` : ""}`

  return (
    <div className={cn(divider && "border-t border-[var(--ton-divider)]")}>
      <div
        className={cn("flex items-center gap-3 py-3 pr-3 pl-3.5", nodes.length > 0 && "cursor-pointer")}
        onClick={() => nodes.length > 0 && onToggle()}
      >
        <span
          className="flex size-10 shrink-0 items-center justify-center rounded-full"
          style={
            active
              ? { background: "var(--ton-blue-wash)", color: "var(--ton-sky)" }
              : { background: "var(--ton-hover)", color: "var(--ton-text-2)" }
          }
        >
          <HugeiconsIcon icon={resolveIcon(meta?.icon)} className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <Link
              to={`/bots/${bot.id}`}
              onClick={(e) => e.stopPropagation()}
              className="truncate text-[15px] font-medium hover:underline"
            >
              {bot.name}
            </Link>
            <Tag tone={STATUS_TONE[bot.status] ?? "blue"}>
              <span className="capitalize">{bot.status}</span>
            </Tag>
            {health && <Tag tone={health.tone}>{health.label}</Tag>}
            {bot.stale_nodes > 0 && <Tag tone="red">{bot.stale_nodes} stale</Tag>}
          </div>
          <div className="truncate text-xs text-[var(--ton-text-2)]">{host(meta?.base_url)}</div>
          {bot.problems?.map((p) => (
            <div key={p} dir="auto" className="text-xs text-[var(--ton-text-2)]">
              {p}
            </div>
          ))}
        </div>
        <div className="shrink-0 text-right">
          <div className="text-sm tabular-nums text-[var(--ton-text-2)]">{ago(bot.last_seen_at)}</div>
          <div className="text-xs text-[var(--ton-text-3)]">{nodeCaption}</div>
        </div>
        <button
          type="button"
          aria-expanded={open}
          aria-label={open ? `Collapse ${bot.name}` : `Expand ${bot.name}`}
          disabled={nodes.length === 0}
          onClick={(e) => {
            e.stopPropagation()
            onToggle()
          }}
          className="flex size-8 shrink-0 items-center justify-center rounded-full text-[var(--ton-text-3)] transition-colors hover:bg-[var(--ton-hover)] disabled:opacity-30 aria-expanded:text-[var(--ton-sky)]"
        >
          <HugeiconsIcon icon={ArrowDown01Icon} className="ton-unfold size-[18px]" />
        </button>
      </div>

      {open && nodes.length > 0 && (
        <div className="t-fade px-3.5 pb-3.5">
          <div className="ton-scroll overflow-x-auto rounded-2xl bg-[var(--ton-hover)]">
            <table className="ton-table">
              <thead>
                <tr>
                  <th>Node</th>
                  <th>Role</th>
                  <th>Region</th>
                  <th>Jobs / Cap</th>
                  <th>Version</th>
                  <th>Last seen</th>
                </tr>
              </thead>
              <tbody>
                {nodes.map((n) => {
                  const load = n.capacity > 0 ? n.active_jobs / n.capacity : 0
                  return (
                    <tr key={n.node_id} data-dim={n.stale}>
                      <td className="ton-mono">{n.node_id}</td>
                      <td className="text-[var(--ton-text-2)]">{n.role}</td>
                      <td className="text-[var(--ton-text-2)]">{n.region}</td>
                      <td>
                        <span className="flex items-center gap-2 tabular-nums">
                          <span className="ton-bar" data-hot={load > 0.85}>
                            <span style={{ width: `${Math.min(100, load * 100)}%` }} />
                          </span>
                          <span className="text-xs">
                            {n.active_jobs} / {n.capacity}
                          </span>
                        </span>
                      </td>
                      <td className="ton-mono text-[var(--ton-text-2)]">{n.version}</td>
                      <td>
                        <span className="flex items-center gap-2 text-xs tabular-nums text-[var(--ton-text-2)]">
                          {ago(n.last_seen_at)}
                          {n.stale && <Tag tone="red">stale</Tag>}
                        </span>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
