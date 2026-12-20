import { useCallback, useRef, useState } from "react"
import { useNavigate } from "react-router-dom"
import { useQuery } from "@tanstack/react-query"
import { HugeiconsIcon } from "@hugeicons/react"
import {
  CheckmarkCircle02Icon,
  DocumentValidationIcon,
  LockPasswordIcon,
  Logout01Icon,
  ServerStack01Icon,
  UnfoldMoreIcon,
  UserMultiple02Icon,
} from "@hugeicons/core-free-icons"

import { account, bots, members } from "@/lib/api"
import { useLogout, useMe } from "@/lib/auth"
import { ChangePasswordDialog, useSwitchTenant } from "@/components/AccountMenu"
import { SlideMenu } from "./SlideMenu"
import { useDismiss } from "./useDismiss"

function initials(name: string) {
  const parts = name.trim().split(/[\s-_]+/).filter(Boolean)
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "?"
}

// AccountCard pins to the bottom of the sidebar. Its menu (opening upward)
// owns everything workspace-level: tenant switch, Fleet, Members, Audit log,
// password, sign out — these are visited rarely, so they no longer take
// permanent sidebar space (Figma "State · Account menu open").
export function AccountCard() {
  const navigate = useNavigate()
  const me = useMe()
  const logout = useLogout()
  const switchTenant = useSwitchTenant()
  const [open, setOpen] = useState(false)
  const [pwOpen, setPwOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const close = useCallback(() => setOpen(false), [])
  useDismiss(open, wrapRef, close, triggerRef)

  const tenants = useQuery({ queryKey: ["tenants"], queryFn: () => account.tenants() })
  const botList = useQuery({ queryKey: ["bots"], queryFn: () => bots.list(), enabled: open })
  const memberList = useQuery({
    queryKey: ["members"],
    queryFn: () => members.list(),
    enabled: open,
    retry: false,
  })

  const list = tenants.data?.tenants ?? []
  const active = list.find((t) => t.active)
  const label = me.data?.name || me.data?.email || "Account"
  const go = (to: string) => {
    close()
    navigate(to)
  }

  return (
    <div ref={wrapRef} className="relative">
      {open && (
        <div className="ton-sheet bottom-full mb-2 py-2" data-side="top" role="dialog" aria-label="Account">
          {list.length > 0 && (
            <>
              <div className="px-[18px] pt-1.5 pb-1 text-xs text-[var(--ton-text-2)]">Workspace</div>
              <SlideMenu
                ariaLabel="Workspaces"
                activeKey={active?.tenant_id}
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
                  onSelect: () => (t.active ? close() : switchTenant.mutate(t.tenant_id)),
                }))}
              />
              <div className="my-1 h-px bg-[var(--ton-divider)]" />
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
            ]}
          />
          <div className="my-1 h-px bg-[var(--ton-divider)]" />
          <SlideMenu
            ariaLabel="Account actions"
            items={[
              {
                key: "password",
                label: "Change password",
                icon: LockPasswordIcon,
                onSelect: () => {
                  close()
                  setPwOpen(true)
                },
              },
              { key: "logout", label: "Log out", icon: Logout01Icon, tone: "danger", onSelect: () => logout.mutate() },
            ]}
          />
        </div>
      )}

      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="ton-card flex w-full items-center gap-3 py-[11px] pr-4 pl-3.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-[var(--ton-blue)]"
        style={{ background: open ? "var(--ton-hover)" : undefined }}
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
        <HugeiconsIcon icon={UnfoldMoreIcon} className="ton-unfold size-[18px] shrink-0 text-[var(--ton-text-2)]" />
      </button>

      <ChangePasswordDialog open={pwOpen} onOpenChange={setPwOpen} />
    </div>
  )
}
