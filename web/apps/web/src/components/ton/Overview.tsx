import type { ReactNode } from "react"
import { useQuery } from "@tanstack/react-query"
import { HugeiconsIcon } from "@hugeicons/react"
import {
  Activity01Icon,
  CheckmarkCircle02Icon,
  Clock01Icon,
  ServerStack01Icon,
  UserIcon,
} from "@hugeicons/core-free-icons"

import { Skeleton } from "@workspace/ui/components/skeleton"

import { bots, members, observability, type FleetBot } from "@/lib/api"
import type { IconData } from "@/lib/icons"
import type {
  SchemaAction,
  SchemaChart,
  SchemaDashboardCard,
  SchemaEventDecl,
} from "@/lib/schema"
import { ActionButton } from "@/components/ActionButton"
import { DashboardCards } from "@/components/DashboardCards"
import { UserMention } from "@/components/UserHoverCard"
import { DeclaredCharts } from "./DeclaredCharts"
import { EventCharts } from "./EventCharts"
import { ActivityDay, ActivityRow } from "./ui"

function relTime(iso?: string): string {
  if (!iso) return "—"
  const t = new Date(iso).getTime()
  const s = Math.max(0, Math.round((Date.now() - t) / 1000))
  if (s < 60) return `${s}s ago`
  if (s < 3600) return `${Math.round(s / 60)}m ago`
  if (s < 86_400) return `${Math.round(s / 3600)}h ago`
  if (s < 2 * 86_400) return "Yesterday"
  return new Date(iso).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  })
}

function dayLabel(iso: string) {
  const d = new Date(iso)
  const today = new Date()
  const y = new Date()
  y.setDate(today.getDate() - 1)
  if (d.toDateString() === today.toDateString()) return "Today"
  if (d.toDateString() === y.toDateString()) return "Yesterday"
  return d.toLocaleDateString(undefined, {
    weekday: "long",
    month: "short",
    day: "numeric",
  })
}

function clock(iso: string) {
  return new Date(iso).toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })
}

// Overview: the right column of the bot home. Everything is read-only and
// schema/endpoint-driven; nothing here is bot-specific (I10).
export function Overview({
  botId,
  cards,
  charts,
  eventDecls,
  actions,
  onOpen,
}: {
  /** schema.global_actions: bot-wide operations such as a broadcast. */
  actions: SchemaAction[]
  botId: string
  cards: SchemaDashboardCard[]
  charts: SchemaChart[]
  eventDecls: SchemaEventDecl[]
  onOpen: (view: "events" | "audit") => void
}) {
  return (
    <div className="flex flex-col gap-4">
      <DashboardCards botId={botId} cards={cards} skipFirst />
      {actions.length > 0 && (
        <section aria-label="Bot actions" className="flex flex-wrap gap-2">
          {actions.map((a) => (
            <ActionButton key={a.id} botId={botId} action={a} />
          ))}
        </section>
      )}
      <DeclaredCharts botId={botId} charts={charts} />
      <EventCharts botId={botId} decls={eventDecls} />
      <div className="grid gap-3 xl:grid-cols-2">
        <Section
          title="Recent events"
          action={{ label: "View all", onClick: () => onOpen("events") }}
        >
          <RecentEvents botId={botId} decls={eventDecls} />
        </Section>
        <div className="flex flex-col gap-4">
          <Section title="Bot status">
            <BotStatus botId={botId} />
          </Section>
          <Section
            title="Operator actions"
            action={{ label: "Audit", onClick: () => onOpen("audit") }}
          >
            <OperatorActions botId={botId} />
          </Section>
        </div>
      </div>
    </div>
  )
}

function Section({
  title,
  action,
  children,
}: {
  title: string
  action?: { label: string; onClick: () => void }
  children: ReactNode
}) {
  return (
    <section className="flex min-w-0 flex-col gap-2">
      <div className="flex items-center justify-between px-1">
        <h2 className="ton-section-title">{title}</h2>
        {action && (
          <button
            type="button"
            onClick={action.onClick}
            className="text-sm font-medium text-[var(--ton-sky)] hover:underline"
          >
            {action.label}
          </button>
        )}
      </div>
      <div className="ton-card overflow-hidden py-1">{children}</div>
    </section>
  )
}

function Placeholder({ rows = 4 }: { rows?: number }) {
  return (
    <div className="flex flex-col gap-3 p-3.5">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-10 w-full bg-[var(--ton-hover)]" />
      ))}
    </div>
  )
}

function Quiet({ children }: { children: ReactNode }) {
  return (
    <div className="px-4 py-8 text-center text-sm text-[var(--ton-text-2)]">
      {children}
    </div>
  )
}

function RecentEvents({
  botId,
  decls,
}: {
  botId: string
  decls: SchemaEventDecl[]
}) {
  const q = useQuery({
    queryKey: ["overview-events", botId],
    queryFn: () => observability.events(botId, { limit: 10 }),
    refetchInterval: 30_000,
  })
  if (q.isLoading) return <Placeholder rows={6} />
  if (q.isError) return <Quiet>Events are unavailable right now.</Quiet>
  const events = q.data?.events ?? []
  if (events.length === 0)
    return (
      <Quiet>No events yet. They appear once the bot posts to /ingest.</Quiet>
    )

  const titleOf = (type: string) => decls.find((d) => d.type === type)?.title
  const days = events.map((e) => dayLabel(e.occurred_at))
  return (
    <div>
      {events.map((e, i) => {
        const title = titleOf(e.type)
        return (
          <div key={e.id}>
            {days[i] !== days[i - 1] && <ActivityDay>{days[i]}</ActivityDay>}
            <ActivityRow
              icon={Activity01Icon}
              tone={/fail|error/i.test(e.type) ? "red" : "blue"}
              title={title ?? e.type}
              subtitle={
                (title || e.telegram_user_id) && (
                  <>
                    {title && e.type}
                    {title && e.telegram_user_id && " · "}
                    {e.telegram_user_id && (
                      <UserMention id={e.telegram_user_id} />
                    )}
                  </>
                )
              }
              meta={clock(e.occurred_at)}
              divider={days[i + 1] === days[i]}
            />
          </div>
        )
      })}
    </div>
  )
}

const HEALTH: Record<
  FleetBot["health"],
  [string, "green" | "amber" | "red" | "blue"]
> = {
  ok: ["Healthy", "green"],
  degraded: ["Degraded", "amber"],
  down: ["Down", "red"],
  unknown: ["Unknown", "blue"],
}

function BotStatus({ botId }: { botId: string }) {
  const fleet = useQuery({
    queryKey: ["fleet"],
    queryFn: () => observability.fleet(),
    refetchInterval: 30_000,
  })
  const today = useQuery({
    queryKey: ["dashboard-events", botId, undefined, 1],
    queryFn: () => observability.rollups(botId, 1),
  })
  if (fleet.isLoading) return <Placeholder rows={3} />
  const fb = fleet.data?.bots.find((b) => b.id === botId)
  const [healthLabel, healthTone] = HEALTH[fb?.health ?? "unknown"]
  const nodes = fb?.nodes.length ?? 0
  const ingested = (today.data?.rollups ?? []).reduce((a, r) => a + r.count, 0)

  return (
    <div>
      <KV icon={CheckmarkCircle02Icon} k="Health">
        <span className="ton-tag" data-tone={healthTone}>
          {healthLabel}
        </span>
      </KV>
      {fb?.problems?.map((p) => (
        <p key={p} dir="auto" className="px-3.5 pb-2 text-xs text-[var(--ton-text-2)]">
          {p}
        </p>
      ))}
      <KV icon={Clock01Icon} k="Last heartbeat">
        {relTime(fb?.last_seen_at)}
      </KV>
      <KV icon={ServerStack01Icon} k="Nodes">
        {nodes === 0
          ? "—"
          : `${nodes - (fb?.stale_nodes ?? 0)} up${fb?.stale_nodes ? ` · ${fb.stale_nodes} stale` : ""}`}
      </KV>
      <KV icon={Activity01Icon} k="Events ingested · today" last>
        {today.isLoading
          ? "…"
          : today.isError
            ? "—"
            : ingested.toLocaleString()}
      </KV>
    </div>
  )
}

function KV({
  icon,
  k,
  children,
  last,
}: {
  icon: IconData
  k: string
  children: ReactNode
  last?: boolean
}) {
  return (
    <div className="flex items-center gap-4 pl-[18px]">
      <HugeiconsIcon
        icon={icon}
        className="size-[22px] shrink-0 text-[var(--ton-text-2)]"
      />
      <div
        className="flex min-h-12 flex-1 items-center justify-between gap-3 pr-4"
        style={{
          borderBottom: last
            ? "1px solid transparent"
            : "1px solid var(--ton-divider)",
        }}
      >
        <span className="text-[15px]">{k}</span>
        <span className="text-[15px] text-[var(--ton-text-2)] tabular-nums">
          {children}
        </span>
      </div>
    </div>
  )
}

function OperatorActions({ botId }: { botId: string }) {
  const audit = useQuery({
    queryKey: ["overview-audit", botId],
    queryFn: () => bots.audit(botId, 8),
  })
  // Names are a nicety: viewers may not list members, so fall back to the id.
  const people = useQuery({
    queryKey: ["members"],
    queryFn: () => members.list(),
    retry: false,
  })
  if (audit.isLoading) return <Placeholder rows={4} />
  if (audit.isError) return <Quiet>Audit log is unavailable right now.</Quiet>
  const entries = audit.data?.entries ?? []
  if (entries.length === 0)
    return <Quiet>No operator actions on this bot yet.</Quiet>

  const nameOf = (id?: string) => {
    if (!id) return "system"
    const m = people.data?.members.find((p) => p.user_id === id)
    return m ? m.name || m.email : id.slice(0, 8)
  }
  return (
    <div>
      {entries.map((e, i) => (
        <ActivityRow
          key={e.id}
          icon={UserIcon}
          tone="neutral"
          title={<span className="font-mono text-sm">{e.action}</span>}
          subtitle={`${nameOf(e.actor_user_id)} · ${e.target}`}
          meta={relTime(e.created_at)}
          divider={i < entries.length - 1}
        />
      ))}
    </div>
  )
}
