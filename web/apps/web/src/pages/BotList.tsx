import { useMutation, useQuery } from "@tanstack/react-query"
import { Navigate, useNavigate } from "react-router-dom"

import { Button } from "@workspace/ui/components/button"
import { Spinner } from "@workspace/ui/components/spinner"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@workspace/ui/components/empty"

import { account, bots, type BotSummary } from "@/lib/api"
import { useLogout, useCanWrite } from "@/lib/auth"

// Root gate. There is no standalone bot-list page anymore — switching between
// bots happens inside the workspace sidebar (BotSwitcher). So the root route
// only decides where to land:
//   - no bots  -> standalone setup screen (Connect a bot), no sidebar
//   - has bots -> redirect straight into the first bot's workspace
export function BotList() {
  const logout = useLogout()
  const canWrite = useCanWrite()
  const navigate = useNavigate()
  const list = useQuery<BotSummary[]>({
    queryKey: ["bots"],
    queryFn: () => bots.list(),
  })
  // This screen has no sidebar, so it must offer the tenant switcher itself —
  // otherwise a user who switches into an empty tenant can only sign out.
  const tenants = useQuery({ queryKey: ["tenants"], queryFn: () => account.tenants() })
  const switchTenant = useMutation({
    mutationFn: (id: string) => account.switchTenant(id),
    onSuccess: () => window.location.assign("/"),
  })
  const otherTenants = (tenants.data?.tenants ?? []).filter((t) => !t.active)

  if (list.isLoading) {
    return (
      <div className="flex min-h-svh items-center justify-center">
        <Spinner />
      </div>
    )
  }

  if (list.data && list.data.length > 0) {
    return <Navigate to={`/bots/${list.data[0].id}`} replace />
  }

  // Empty state: full-screen setup, no sidebar.
  return (
    <div className="mx-auto flex min-h-svh max-w-lg flex-col justify-center gap-6 p-6">
      <Empty>
        <EmptyHeader>
          <EmptyTitle>Connect your first bot</EmptyTitle>
          <EmptyDescription>
            BotMother operates bots that run elsewhere. Register one to start.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          {canWrite ? (
            <Button onClick={() => navigate("/connect")}>Connect a bot</Button>
          ) : (
            <p className="text-xs text-muted-foreground">
              Ask an operator to connect a bot.
            </p>
          )}
          {otherTenants.length > 0 && (
            <div className="mt-2 flex flex-col items-center gap-2">
              <p className="text-xs text-muted-foreground">Or switch to another tenant</p>
              <div className="flex flex-wrap justify-center gap-2">
                {otherTenants.map((t) => (
                  <Button
                    key={t.tenant_id}
                    variant="outline"
                    size="sm"
                    disabled={switchTenant.isPending}
                    onClick={() => switchTenant.mutate(t.tenant_id)}
                  >
                    {t.name}
                    <span className="text-muted-foreground">{t.role}</span>
                  </Button>
                ))}
              </div>
            </div>
          )}
          <button
            className="mt-2 text-xs text-muted-foreground underline-offset-4 hover:underline"
            onClick={() => logout.mutate()}
          >
            Sign out
          </button>
        </EmptyContent>
      </Empty>
    </div>
  )
}
