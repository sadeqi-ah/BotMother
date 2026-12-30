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

import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "@workspace/ui/components/item"

import { bots, observability } from "@/lib/api"
import type { IconData } from "@/lib/icons"
import type {
  SchemaAction,
  SchemaChart,
  SchemaDashboardCard,
  SchemaEventDecl,
} from "@/lib/schema"
import { HEALTH } from "@/lib/status"
import { ago, stamp } from "@/lib/time"
import { useActorNames } from "@/lib/useActorNames"
import { ActionButton } from "@/components/ActionButton"
import { EmptyCard, LoadingRows, Section } from "@/components/page"
import { UserMention } from "@/components/UserHoverCard"
import { DashboardCards } from "./DashboardCards"
import { DeclaredCharts } from "./DeclaredCharts"
import { EventCharts } from "./EventCharts"

// Overview: the first page of a bot. Everything is read-only and comes from
// the schema or an endpoint; nothing here is bot-specific (I10).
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
  const seeAll = (view: "events" | "audit") => (
    <Button
      size="sm"
      variant="ghost"
      className="-me-1"
      onClick={() => onOpen(view)}
    >
      See all
    </Button>
  )

  return (
    <>
      <DashboardCards botId={botId} cards={cards} />
      {actions.length > 0 && (
        <section aria-label="Bot actions" className="flex flex-wrap gap-2 px-1">
          {actions.map((a) => (
            <ActionButton key={a.id} botId={botId} action={a} />
          ))}
        </section>
      )}
      <DeclaredCharts botId={botId} charts={charts} />
      <EventCharts botId={botId} decls={eventDecls} />
      <div className="grid grid-cols-1 items-start gap-4 @min-[72rem]/side-cards:grid-cols-2">
        <Section title="Latest events" action={seeAll("events")}>
          <LatestEvents botId={botId} decls={eventDecls} />
        </Section>
        <div className="flex min-w-0 flex-col gap-4">
          <Section title="Bot status">
            <BotStatus botId={botId} />
          </Section>
          <Section title="Operator actions" action={seeAll("audit")}>
            <OperatorActions botId={botId} />
          </Section>
        </div>
      </div>
    </>
  )
}

function LatestEvents({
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
  if (q.isLoading) return <LoadingRows rows={6} />
  if (q.isError) return <EmptyCard title="Events are unavailable right now" />
  const events = q.data?.events ?? []
  if (events.length === 0)
    return (
      <EmptyCard title="No events yet">
        They appear once the bot posts to /ingest.
      </EmptyCard>
    )

  return (
    <ItemGroup>
      {events.map((e) => {
        const title = decls.find((d) => d.type === e.type)?.title
        return (
          <Item key={e.id}>
            <ItemMedia
              variant="image"
              className={
                /fail|error/i.test(e.type)
                  ? "bg-danger-soft text-danger"
                  : undefined
              }
            >
              <HugeiconsIcon icon={Activity01Icon} strokeWidth={2} />
            </ItemMedia>
            <ItemContent>
              <ItemTitle dir="auto">{title ?? e.type}</ItemTitle>
              {(title || e.telegram_user_id) && (
                <ItemDescription>
                  {title && e.type}
                  {title && e.telegram_user_id && " · "}
                  {e.telegram_user_id && (
                    <UserMention id={e.telegram_user_id} />
                  )}
                </ItemDescription>
              )}
            </ItemContent>
            <When>{stamp(e.occurred_at)}</When>
          </Item>
        )
      })}
    </ItemGroup>
  )
}

function When({ children }: { children: ReactNode }) {
  return (
    <ItemActions className="text-[13px]/[18px] font-medium text-muted-foreground tabular-nums">
      {children}
    </ItemActions>
  )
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
  if (fleet.isLoading) return <LoadingRows rows={4} />
  const bot = fleet.data?.bots.find((b) => b.id === botId)
  const health = HEALTH[bot?.health ?? "unknown"]
  const nodes = bot?.nodes?.length ?? 0
  const ingested = (today.data?.rollups ?? []).reduce((a, r) => a + r.count, 0)

  return (
    <ItemGroup>
      <Fact
        icon={CheckmarkCircle02Icon}
        name="Health"
        detail={bot?.problems?.join(" · ")}
      >
        <Badge variant={health.variant}>{health.label}</Badge>
      </Fact>
      <Fact icon={Clock01Icon} name="Last heartbeat">
        {ago(bot?.last_seen_at)}
      </Fact>
      <Fact icon={ServerStack01Icon} name="Nodes">
        {nodes === 0
          ? "—"
          : `${nodes - (bot?.stale_nodes ?? 0)} up${bot?.stale_nodes ? ` · ${bot.stale_nodes} stale` : ""}`}
      </Fact>
      <Fact icon={Activity01Icon} name="Events today">
        {today.isLoading
          ? "…"
          : today.isError
            ? "—"
            : ingested.toLocaleString()}
      </Fact>
    </ItemGroup>
  )
}

function Fact({
  icon,
  name,
  detail,
  children,
}: {
  icon: IconData
  name: string
  detail?: string
  children: ReactNode
}) {
  return (
    <Item>
      <ItemMedia className="text-muted-foreground">
        <HugeiconsIcon icon={icon} strokeWidth={2} />
      </ItemMedia>
      <ItemContent>
        <ItemTitle>{name}</ItemTitle>
        {detail && (
          <ItemDescription dir="auto" className="whitespace-normal">
            {detail}
          </ItemDescription>
        )}
      </ItemContent>
      <ItemActions className="font-medium text-muted-foreground tabular-nums">
        {children}
      </ItemActions>
    </Item>
  )
}

function OperatorActions({ botId }: { botId: string }) {
  const audit = useQuery({
    queryKey: ["overview-audit", botId],
    queryFn: () => bots.audit(botId, 8),
  })
  const actorNames = useActorNames()
  if (audit.isLoading) return <LoadingRows rows={4} />
  if (audit.isError)
    return <EmptyCard title="The audit log is unavailable right now" />
  const entries = audit.data?.entries ?? []
  if (entries.length === 0)
    return <EmptyCard title="No operator actions on this bot yet" />

  // Names are a nicety: who may not list members sees the id.
  const nameOf = (id?: string) =>
    id ? (actorNames.get(id) ?? id.slice(0, 8)) : "System"
  return (
    <ItemGroup>
      {entries.map((e) => (
        <Item key={e.id}>
          <ItemMedia
            variant="image"
            className="bg-secondary text-secondary-foreground"
          >
            <HugeiconsIcon icon={UserIcon} strokeWidth={2} />
          </ItemMedia>
          <ItemContent>
            <ItemTitle>{e.action}</ItemTitle>
            <ItemDescription>
              {nameOf(e.actor_user_id)} · {e.target}
            </ItemDescription>
          </ItemContent>
          <When>{ago(e.created_at)}</When>
        </Item>
      ))}
    </ItemGroup>
  )
}
