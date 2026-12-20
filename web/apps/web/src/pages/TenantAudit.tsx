import { useMemo } from "react"
import { Link } from "react-router-dom"
import { useQuery } from "@tanstack/react-query"
import { HugeiconsIcon } from "@hugeicons/react"
import { ArrowLeft02Icon } from "@hugeicons/core-free-icons"

import { Button } from "@workspace/ui/components/button"

import { bots, members, tenantAudit } from "@/lib/api"
import { AuditTable } from "./AuditPanel"

// TenantAudit is GET /admin/audit (brief §7.3): every audited event in the
// active tenant — bot writes/actions and panel-admin changes — with bot and
// actor names resolved client-side from the lists the user can already see.
export function TenantAudit() {
  const q = useQuery({ queryKey: ["tenant-audit"], queryFn: () => tenantAudit.list(200) })
  const botList = useQuery({ queryKey: ["bots"], queryFn: () => bots.list() })
  const memberList = useQuery({ queryKey: ["members"], queryFn: () => members.list() })

  const botNames = useMemo(
    () => new Map((botList.data ?? []).map((b) => [b.id, b.name])),
    [botList.data]
  )
  const actorNames = useMemo(
    () => new Map((memberList.data?.members ?? []).map((m) => [m.user_id, m.name || m.email])),
    [memberList.data]
  )

  return (
    <div className="mx-auto flex min-h-svh max-w-6xl flex-col gap-6 p-6">
      <header className="flex items-center gap-3 border-b border-border pb-4">
        <Link to="/">
          <Button variant="ghost" size="sm">
            <HugeiconsIcon icon={ArrowLeft02Icon} data-icon="inline-start" />
            Bots
          </Button>
        </Link>
        <h1 className="text-lg font-semibold">Audit log</h1>
        <span className="text-xs text-muted-foreground">latest 200 entries</span>
      </header>

      <AuditTable
        entries={q.data?.entries}
        isLoading={q.isLoading}
        error={q.error}
        emptyText="Bot actions, writes, config and member changes in this tenant will appear here."
        botNames={botNames}
        actorNames={actorNames}
      />
    </div>
  )
}
