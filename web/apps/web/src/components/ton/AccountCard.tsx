import { useState } from "react"
import { useNavigate } from "react-router-dom"
import { useQuery } from "@tanstack/react-query"
import { HugeiconsIcon } from "@hugeicons/react"
import {
  Cancel01Icon,
  CheckmarkCircle02Icon,
  DocumentValidationIcon,
  LockPasswordIcon,
  Logout01Icon,
  ServerStack01Icon,
  UnfoldMoreIcon,
  UserMultiple02Icon,
} from "@hugeicons/core-free-icons"

import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@workspace/ui/components/dialog"

import { account, bots, members } from "@/lib/api"
import { useLogout, useMe } from "@/lib/auth"
import { ChangePasswordDialog, useSwitchTenant } from "@/components/AccountMenu"
import { SlideMenu } from "./SlideMenu"
import { TonButton } from "./ui"

function initials(name: string) {
  const parts = name.trim().split(/[\s-_]+/).filter(Boolean)
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "?"
}

// AccountCard pins to the bottom of the sidebar. It opens the account dialog,
// which owns everything workspace-level: tenant switch, Fleet, Members, Audit
// log, password, sign out — visited rarely, so no permanent sidebar space.
export function AccountCard() {
  const me = useMe()
  const tenants = useQuery({ queryKey: ["tenants"], queryFn: () => account.tenants() })
  const [open, setOpen] = useState(false)
  const [pwOpen, setPwOpen] = useState(false)

  const active = tenants.data?.tenants.find((t) => t.active)
  const label = me.data?.name || me.data?.email || "Account"

  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className="ton-card flex w-full items-center gap-3 py-[11px] pr-4 pl-3.5 text-left outline-none transition-colors hover:bg-[var(--ton-hover)] focus-visible:ring-2 focus-visible:ring-[var(--ton-blue)]"
      >
        <span className="ton-avatar" data-tone="neutral">
          {label.charAt(0).toUpperCase()}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-medium">{label}</span>
          <span className="block truncate text-xs text-[var(--ton-text-2)] capitalize">
            {me.data?.role}
            {active ? ` · ${active.name}` : ""}
          </span>
        </span>
        <HugeiconsIcon icon={UnfoldMoreIcon} className="size-[18px] shrink-0 text-[var(--ton-text-2)]" />
      </button>

      <AccountDialog
        open={open}
        onOpenChange={setOpen}
        onChangePassword={() => {
          setOpen(false)
          setPwOpen(true)
        }}
      />
      <ChangePasswordDialog open={pwOpen} onOpenChange={setPwOpen} />
    </>
  )
}

function AccountDialog({
  open,
  onOpenChange,
  onChangePassword,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onChangePassword: () => void
}) {
  const navigate = useNavigate()
  const me = useMe()
  const logout = useLogout()
  const switchTenant = useSwitchTenant()
  const tenants = useQuery({ queryKey: ["tenants"], queryFn: () => account.tenants() })
  const botList = useQuery({ queryKey: ["bots"], queryFn: () => bots.list(), enabled: open })
  const memberList = useQuery({ queryKey: ["members"], queryFn: () => members.list(), enabled: open, retry: false })

  const list = tenants.data?.tenants ?? []
  const label = me.data?.name || me.data?.email || "Account"
  const go = (to: string) => {
    onOpenChange(false)
    navigate(to)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent showCloseButton={false} className="ton-picker">
        <div className="ton-picker__head">
          <span />
          <div className="flex min-w-0 flex-col items-center gap-2 pt-2 text-center">
            <span className="ton-avatar !size-16 !text-2xl" data-tone="neutral">
              {label.charAt(0).toUpperCase()}
            </span>
            <div className="min-w-0 max-w-full">
              <DialogTitle className="truncate !text-[17px]">{label}</DialogTitle>
              <DialogDescription className="truncate !text-xs">
                {me.data?.email}
                {me.data?.role ? <span className="capitalize"> · {me.data.role}</span> : null}
              </DialogDescription>
            </div>
          </div>
          <DialogClose className="ton-iconbtn self-start" aria-label="Close">
            <HugeiconsIcon icon={Cancel01Icon} />
          </DialogClose>
        </div>

        <div className="-mx-4 flex flex-col">
          {list.length > 0 && (
            <>
              <div className="px-[22px] pb-1 text-xs text-[var(--ton-text-2)]">Workspace</div>
              <SlideMenu
                ariaLabel="Workspaces"
                activeKey={list.find((t) => t.active)?.tenant_id}
                items={list.map((t) => ({
                  key: t.tenant_id,
                  label: t.name,
                  description: <span className="capitalize">{t.role}</span>,
                  leading: (
                    <span className="ton-avatar" data-tone={t.active ? "blue" : "slate"}>
                      {initials(t.name)}
                    </span>
                  ),
                  trailing: t.active ? (
                    <HugeiconsIcon icon={CheckmarkCircle02Icon} className="size-[22px] text-[var(--ton-sky)]" />
                  ) : undefined,
                  disabled: switchTenant.isPending,
                  onSelect: () => (t.active ? onOpenChange(false) : switchTenant.mutate(t.tenant_id)),
                }))}
              />
              <div className="my-1.5 h-px bg-[var(--ton-divider)]" />
            </>
          )}
          <SlideMenu
            ariaLabel="Workspace pages"
            items={[
              {
                key: "fleet",
                label: "Fleet",
                icon: ServerStack01Icon,
                trailing: botList.data ? `${botList.data.length} bots` : undefined,
                onSelect: () => go("/fleet"),
              },
              {
                key: "members",
                label: "Members",
                icon: UserMultiple02Icon,
                trailing: memberList.data?.members.length,
                onSelect: () => go("/members"),
              },
              {
                key: "audit",
                label: "Audit log",
                icon: DocumentValidationIcon,
                trailing: "All bots",
                onSelect: () => go("/audit"),
              },
              { key: "password", label: "Change password", icon: LockPasswordIcon, onSelect: onChangePassword },
            ]}
          />
        </div>

        <TonButton
          tone="danger"
          size="l"
          icon={Logout01Icon}
          className="w-full"
          disabled={logout.isPending}
          onClick={() => logout.mutate()}
        >
          Log out
        </TonButton>
      </DialogContent>
    </Dialog>
  )
}
