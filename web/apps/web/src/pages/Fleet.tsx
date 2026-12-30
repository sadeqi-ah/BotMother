import { useState } from "react"
import { Link } from "react-router-dom"
import { useQuery } from "@tanstack/react-query"
import { HugeiconsIcon } from "@hugeicons/react"
import { ArrowDown01Icon, Refresh01Icon } from "@hugeicons/core-free-icons"

import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@workspace/ui/components/collapsible"
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "@workspace/ui/components/item"
import { Progress } from "@workspace/ui/components/progress"
import { Stat, StatLabel, StatValue } from "@workspace/ui/components/stat"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@workspace/ui/components/table"

import {
  bots as botsApi,
  observability,
  type BotSummary,
  type FleetBot,
} from "@/lib/api"
import { useIconResolver } from "@/lib/icons"
import { lastBot } from "@/lib/lastBot"
import { HEALTH, STATUS_VARIANT } from "@/lib/status"
import { host, plural } from "@/lib/text"
import { ago } from "@/lib/time"
import {
  EmptyCard,
  ErrorNotice,
  LoadingRows,
  PageTitle,
} from "@/components/page"

const needsAttention = (b: FleetBot) =>
  b.health === "degraded" || b.health === "down" || b.stale_nodes > 0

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
  const last = lastBot()?.id

  const fleet = q.data?.bots ?? []
  const healthy = fleet.filter((b) => b.health === "ok").length
  const unhealthy = fleet.filter(
    (b) => b.health === "degraded" || b.health === "down"
  ).length
  const stale = fleet.reduce((n, b) => n + b.stale_nodes, 0)

  return (
    <>
      <PageTitle
        title="Fleet"
        description="Every bot of this workspace and its nodes"
        actions={
          <Button
            size="sm"
            variant="secondary"
            loading={q.isFetching && !q.isLoading}
            onClick={() => q.refetch()}
          >
            <HugeiconsIcon icon={Refresh01Icon} strokeWidth={2} />
            Refresh
          </Button>
        }
      />

      {q.isError && (
        <ErrorNotice
          title="Could not load the fleet"
          error={q.error}
          onRetry={() => q.refetch()}
        />
      )}
      {q.isLoading && <LoadingRows />}

      {!q.isLoading && !q.isError && fleet.length === 0 && (
        <EmptyCard title="No bots">
          Connect a bot to see it in the fleet.
        </EmptyCard>
      )}

      {fleet.length > 0 && (
        <>
          <div className="grid grid-cols-2 gap-2 @min-[40rem]/side-cards:grid-cols-4 @min-[60rem]/side-cards:gap-4">
            <Count label="Bots" value={fleet.length} />
            <Count label="Healthy" value={healthy} />
            <Count
              label="Degraded or down"
              value={unhealthy}
              className={unhealthy ? "text-warning" : undefined}
            />
            <Count
              label="Stale nodes"
              value={stale}
              className={stale ? "text-danger" : undefined}
            />
          </div>
          <ItemGroup>
            {fleet.map((b) => (
              <FleetRow
                key={b.id}
                bot={b}
                meta={meta.get(b.id)}
                isLast={b.id === last}
              />
            ))}
          </ItemGroup>
        </>
      )}
    </>
  )
}

function Count({
  label,
  value,
  className,
}: {
  label: string
  value: number
  className?: string
}) {
  return (
    <Stat>
      <StatLabel>{label}</StatLabel>
      <StatValue className={className}>{value.toLocaleString()}</StatValue>
    </Stat>
  )
}

function FleetRow({
  bot,
  meta,
  isLast,
}: {
  bot: FleetBot
  meta?: BotSummary
  isLast: boolean
}) {
  const nodes = bot.nodes ?? []
  // Null until someone opens or closes it: until then it follows its health.
  const [toggled, setToggled] = useState<boolean | null>(null)
  const open = nodes.length > 0 && (toggled ?? (needsAttention(bot) || isLast))
  const resolveIcon = useIconResolver([meta?.icon])
  const health = HEALTH[bot.health]

  return (
    <Collapsible open={open} onOpenChange={setToggled}>
      <Item>
        <ItemMedia
          variant="image"
          className={
            bot.status === "active"
              ? undefined
              : "bg-secondary text-secondary-foreground"
          }
        >
          <HugeiconsIcon icon={resolveIcon(meta?.icon)} strokeWidth={2} />
        </ItemMedia>
        <ItemContent>
          <ItemTitle className="flex flex-wrap items-center gap-1.5">
            <Link
              to={`/bots/${bot.id}`}
              className="truncate rounded-sm outline-offset-2 outline-ring hover:text-link focus-visible:outline-2"
            >
              {bot.name}
            </Link>
            <Badge
              size="sm"
              variant={STATUS_VARIANT[bot.status] ?? "secondary"}
              className="capitalize"
            >
              {bot.status}
            </Badge>
            {bot.health !== "unknown" && (
              <Badge size="sm" variant={health.variant}>
                {health.label}
              </Badge>
            )}
            {bot.stale_nodes > 0 && (
              <Badge size="sm" variant="destructive">
                {bot.stale_nodes} stale
              </Badge>
            )}
          </ItemTitle>
          <ItemDescription dir="auto" className="line-clamp-none">
            {[host(meta?.base_url), ...(bot.problems ?? [])]
              .filter(Boolean)
              .join(" · ")}
          </ItemDescription>
        </ItemContent>
        <ItemContent>
          <ItemTitle>{ago(bot.last_seen_at)}</ItemTitle>
          <ItemDescription>
            {nodes.length ? plural(nodes.length, "node") : "No nodes yet"}
          </ItemDescription>
        </ItemContent>
        <ItemActions>
          <CollapsibleTrigger asChild>
            <Button
              size="icon-sm"
              variant="ghost"
              disabled={nodes.length === 0}
              aria-label={`Nodes of ${bot.name}`}
              className="[&_svg]:transition-[rotate] [&_svg]:duration-200 data-[state=open]:[&_svg]:rotate-180"
            >
              <HugeiconsIcon icon={ArrowDown01Icon} strokeWidth={2} />
            </Button>
          </CollapsibleTrigger>
        </ItemActions>
      </Item>
      <CollapsibleContent>
        <div className="px-2 pb-3">
          <Table aria-label={`Nodes of ${bot.name}`}>
            <TableHeader>
              <TableRow>
                <TableHead>Node</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Region</TableHead>
                <TableHead>Jobs</TableHead>
                <TableHead>Version</TableHead>
                <TableHead numeric>Last seen</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {nodes.map((n) => (
                <TableRow key={n.node_id}>
                  <TableCell>
                    <span className="flex items-center gap-2 font-mono text-[13px]">
                      {n.node_id}
                      {n.stale && (
                        <Badge size="sm" variant="destructive">
                          Stale
                        </Badge>
                      )}
                    </span>
                  </TableCell>
                  <TableCell>{n.role}</TableCell>
                  <TableCell>{n.region}</TableCell>
                  <TableCell>
                    <span className="flex items-center gap-2 tabular-nums">
                      <Progress
                        aria-label={`Load of ${n.node_id}`}
                        value={n.active_jobs}
                        max={Math.max(1, n.capacity)}
                        className="w-16"
                      />
                      {n.active_jobs} of {n.capacity}
                    </span>
                  </TableCell>
                  <TableCell className="font-mono text-[13px]">
                    {n.version}
                  </TableCell>
                  <TableCell numeric>{ago(n.last_seen_at)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}
