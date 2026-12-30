import { useMemo, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { HugeiconsIcon } from "@hugeicons/react"
import { ViewIcon } from "@hugeicons/core-free-icons"

import { Avatar, AvatarFallback } from "@workspace/ui/components/avatar"
import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import {
  DataTable,
  type DataTableColumn,
  type DataTableFilter,
} from "@workspace/ui/components/data-table"
import { DropdownMenuItem } from "@workspace/ui/components/dropdown-menu"
import { ToolCallData } from "@workspace/ui/components/tool-call"

import { bots, type AuditEntry } from "@/lib/api"
import { initial } from "@/lib/text"
import { stamp } from "@/lib/time"
import { useActorNames } from "@/lib/useActorNames"
import { ErrorNotice, FormDialog, PageTitle } from "@/components/page"

// actionVariant colours an audit action so destructive writes stand out.
function actionVariant(action: string) {
  if (/(delete|remove|ban|refund|deactivate|revoke)/.test(action))
    return "destructive"
  if (
    /^(config|schema|secret|status)\b/.test(action) ||
    action.includes("rotate")
  )
    return "warning"
  return "default"
}

function json(v: unknown) {
  return v == null ? "—" : JSON.stringify(v, null, 2)
}

interface AuditTableProps {
  entries: AuditEntry[] | undefined
  isLoading: boolean
  error: unknown
  onRetry?: () => void
  emptyText: string
  actorNames: Map<string, string>
  // When given, the table adds a Bot column (tenant-wide audit).
  botNames?: Map<string, string>
}

const optionsOf = (values: string[]) =>
  [...new Set(values)].sort().map((value) => ({ value, label: value }))

// AuditTable shows an audit trail to search, filter and export. What was sent
// and what came back open in a window. Shared by the panel of a bot and the
// workspace-wide /audit page so both read the same way.
export function AuditTable({
  entries,
  isLoading,
  error,
  onRetry,
  emptyText,
  actorNames,
  botNames,
}: AuditTableProps) {
  const [openId, setOpenId] = useState<string | null>(null)

  const { rows, columns, filters } = useMemo(() => {
    const rows = (entries ?? []).map((e) => ({
      ...e,
      actor: e.actor_user_id
        ? (actorNames.get(e.actor_user_id) ?? "Former member")
        : "System",
      bot: e.bot_id ? (botNames?.get(e.bot_id) ?? "Deleted bot") : "—",
      target:
        (/^(member|user)\./.test(e.action) && actorNames.get(e.target)) ||
        e.target,
    }))
    type Row = (typeof rows)[number]

    const columns: DataTableColumn<Row>[] = [
      {
        id: "action",
        header: "Action",
        value: (r) => r.action,
        cell: (r) => (
          <Badge variant={actionVariant(r.action)}>{r.action}</Badge>
        ),
      },
      ...(botNames
        ? [
            {
              id: "bot",
              header: "Bot",
              value: (r: Row) => r.bot,
              cell: (r: Row) => r.bot,
            },
          ]
        : []),
      {
        id: "actor",
        header: "Actor",
        value: (r) => r.actor,
        cell: (r) => (
          <span className="flex items-center gap-2">
            <Avatar size="xs">
              <AvatarFallback>{initial(r.actor)}</AvatarFallback>
            </Avatar>
            {r.actor}
          </span>
        ),
      },
      {
        id: "target",
        header: "Target",
        value: (r) => r.target,
        className: "max-w-56 truncate",
        cell: (r) => r.target,
      },
      {
        id: "when",
        header: "When",
        value: (r) => new Date(r.created_at),
        numeric: true,
        cell: (r) => stamp(r.created_at),
      },
    ]

    const filters: DataTableFilter<Row>[] = [
      {
        id: "action",
        label: "Action",
        options: optionsOf(rows.map((r) => r.action)),
        test: (r, option) => r.action === option,
      },
      {
        id: "actor",
        label: "Actor",
        options: optionsOf(rows.map((r) => r.actor)),
        test: (r, option) => r.actor === option,
      },
    ]
    return { rows, columns, filters }
  }, [entries, actorNames, botNames])

  if (error)
    return (
      <ErrorNotice
        title="Could not load the audit log"
        error={error}
        onRetry={onRetry}
      />
    )

  const open = rows.find((r) => r.id === openId)

  return (
    <>
      <DataTable
        label="Audit log"
        data={rows}
        columns={columns}
        filters={filters}
        getRowId={(r) => r.id}
        getRowLabel={(r) => `${r.action} of ${r.actor}, ${stamp(r.created_at)}`}
        getSearchText={(r) =>
          [r.action, r.actor, r.target, r.bot, JSON.stringify(r.request)].join(
            " "
          )
        }
        renderItem={(r) => ({
          media: (
            <Avatar>
              <AvatarFallback>{initial(r.actor)}</AvatarFallback>
            </Avatar>
          ),
          title: r.action,
          description: `${r.actor} · ${r.target}`,
          value: stamp(r.created_at),
          detail: botNames && r.bot,
        })}
        rowActions={(r) => (
          <DropdownMenuItem onSelect={() => setOpenId(r.id)}>
            <HugeiconsIcon icon={ViewIcon} strokeWidth={2} />
            Request and result
          </DropdownMenuItem>
        )}
        exportName="audit-log"
        pageSizes={[25, 50, 100]}
        loading={isLoading}
        labels={{
          emptyTitle: "Nothing here yet",
          emptyDescription: emptyText,
        }}
      />
      <FormDialog
        open={open != null}
        onOpenChange={(o) => !o && setOpenId(null)}
        title={open?.action}
        description={
          open && `${open.actor} · ${open.target} · ${stamp(open.created_at)}`
        }
        footer={
          <Button variant="secondary" onClick={() => setOpenId(null)}>
            Close
          </Button>
        }
      >
        <ToolCallData label="Request">{json(open?.request)}</ToolCallData>
        <ToolCallData label="Result">{json(open?.result)}</ToolCallData>
      </FormDialog>
    </>
  )
}

// AuditPanel shows one bot's audit trail (writes, actions, config changes).
export function AuditPanel({
  botId,
  botName,
}: {
  botId: string
  botName: string
}) {
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["audit", botId],
    queryFn: () => bots.audit(botId, 200),
  })
  const actorNames = useActorNames()
  return (
    <>
      <PageTitle
        title="Audit"
        description={`The latest 200 changes made to ${botName} from the panel`}
      />
      <AuditTable
        entries={data?.entries}
        isLoading={isLoading}
        error={error}
        onRetry={() => refetch()}
        actorNames={actorNames}
        emptyText="Actions, writes and settings changes of this bot will appear here."
      />
    </>
  )
}
