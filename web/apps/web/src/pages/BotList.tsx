import { useMutation, useQuery } from "@tanstack/react-query"
import { Navigate, useNavigate } from "react-router-dom"

import { HugeiconsIcon } from "@hugeicons/react"
import {
  Logout01Icon,
  PlusSignIcon,
  RoboticIcon,
} from "@hugeicons/core-free-icons"

import { SlideMenu } from "@/components/ton/SlideMenu"
import { TonButton, TonSpinner } from "@/components/ton/ui"
import { useTonBody } from "@/components/ton/useTonBody"

import { account, bots, type BotSummary } from "@/lib/api"
import { useLogout, useCanWrite } from "@/lib/auth"

// Root gate. There is no standalone bot-list page anymore — switching between
// bots happens inside the workspace sidebar (BotSwitcher). So the root route
// only decides where to land:
//   - no bots  -> standalone setup screen (Connect a bot), no sidebar
//   - has bots -> redirect straight into the first bot's workspace
export function BotList() {
  useTonBody()
  const logout = useLogout()
  const canWrite = useCanWrite()
  const navigate = useNavigate()
  const list = useQuery<BotSummary[]>({
    queryKey: ["bots"],
    queryFn: () => bots.list(),
  })
  // This screen has no sidebar, so it must offer the tenant switcher itself —
  // otherwise a user who switches into an empty tenant can only sign out.
  const tenants = useQuery({
    queryKey: ["tenants"],
    queryFn: () => account.tenants(),
  })
  const switchTenant = useMutation({
    mutationFn: (id: string) => account.switchTenant(id),
    onSuccess: () => window.location.assign("/"),
  })
  const otherTenants = (tenants.data?.tenants ?? []).filter((t) => !t.active)

  if (list.isLoading) {
    return (
      <div className="ton flex min-h-svh items-center justify-center">
        <TonSpinner size={28} />
      </div>
    )
  }

  if (list.data && list.data.length > 0) {
    return <Navigate to={`/bots/${list.data[0].id}`} replace />
  }

  // Empty state: full-screen setup, no sidebar.
  return (
    <div className="ton flex min-h-svh items-center justify-center p-4">
      <div className="flex w-full max-w-[420px] flex-col gap-3">
        <section className="ton-card flex flex-col items-center gap-5 px-6 pt-8 pb-6 text-center">
          <span className="ton-avatar !size-16" data-tone="blue">
            <HugeiconsIcon icon={RoboticIcon} className="size-8" />
          </span>
          <div>
            <h1 className="text-xl font-semibold">Connect your first bot</h1>
            <p className="mt-1 text-sm text-[var(--ton-text-2)]">
              BotMother operates bots that run elsewhere. Register one to start.
            </p>
          </div>
          {canWrite ? (
            <TonButton
              tone="primary"
              size="l"
              icon={PlusSignIcon}
              className="w-full"
              onClick={() => navigate("/connect")}
            >
              Connect a bot
            </TonButton>
          ) : (
            <p className="text-xs text-[var(--ton-text-2)]">
              Ask an operator to connect a bot.
            </p>
          )}
        </section>

        {otherTenants.length > 0 && (
          <section className="ton-card overflow-hidden py-1.5">
            <div className="px-[18px] pt-1.5 pb-1 text-xs text-[var(--ton-text-2)]">
              Or switch workspace
            </div>
            <SlideMenu
              ariaLabel="Workspaces"
              items={otherTenants.map((t) => ({
                key: t.tenant_id,
                label: t.name,
                description: <span className="capitalize">{t.role}</span>,
                leading: (
                  <span className="ton-avatar" data-tone="slate">
                    {t.name.charAt(0).toUpperCase()}
                  </span>
                ),
                disabled: switchTenant.isPending,
                onSelect: () => switchTenant.mutate(t.tenant_id),
              }))}
            />
          </section>
        )}

        <TonButton
          tone="ghost"
          icon={Logout01Icon}
          className="self-center"
          onClick={() => logout.mutate()}
        >
          Sign out
        </TonButton>
      </div>
    </div>
  )
}
