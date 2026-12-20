import { useMemo } from "react"
import { useQuery } from "@tanstack/react-query"

import { bots, tenantAudit } from "@/lib/api"
import { useActorNames } from "@/lib/useActorNames"
import { PageHeader } from "@/components/ton/ui"
import { AuditTable } from "./AuditPanel"

// TenantAudit is GET /admin/audit (brief §7.3): every audited event in the
// active tenant — bot writes/actions and panel-admin changes — with bot and
// actor names resolved client-side from the lists the user can already see.
export function TenantAudit() {
  const q = useQuery({ queryKey: ["tenant-audit"], queryFn: () => tenantAudit.list(200) })
  const botList = useQuery({ queryKey: ["bots"], queryFn: () => bots.list() })
  const actorNames = useActorNames()
  const botNames = useMemo(() => new Map((botList.data ?? []).map((b) => [b.id, b.name])), [botList.data])

  return (
    <>
      <PageHeader title="Audit log" subtitle="Every audited change in this workspace, across all bots · latest 200" />
      <AuditTable
        entries={q.data?.entries}
        isLoading={q.isLoading}
        error={q.error}
        emptyText="Bot actions, writes, config and member changes in this workspace will appear here."
        botNames={botNames}
        actorNames={actorNames}
      />
    </>
  )
}
