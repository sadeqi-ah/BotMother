import { useRef, useState, type ReactNode } from "react"
import { useNavigate } from "react-router-dom"
import { useQuery } from "@tanstack/react-query"
import { HugeiconsIcon } from "@hugeicons/react"
import {
  DocumentValidationIcon,
  LockPasswordIcon,
  Logout01Icon,
  ServerStack01Icon,
  Tick02Icon,
  UserMultiple02Icon,
} from "@hugeicons/core-free-icons"

import { Avatar, AvatarFallback } from "@workspace/ui/components/avatar"
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/dialog"
import { HoverHighlight } from "@workspace/ui/components/hover-highlight"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@workspace/ui/components/popover"
import { AccountCard } from "@workspace/ui/components/side-cards"
import { Tabs, TabsList, TabsTrigger } from "@workspace/ui/components/tabs"
import { cn } from "@workspace/ui/lib/utils"

import { account } from "@/lib/api"
import { useLogout, useMe, useSwitchTenant } from "@/lib/auth"
import type { IconData } from "@/lib/icons"
import { initial } from "@/lib/text"
import { ChangePasswordDialog } from "@/components/ChangePasswordDialog"
import { useTheme } from "@/components/theme-provider"

// The account at the end of the side cards. It holds everything about the
// workspace: switching it, its pages, the theme, the password, signing out. A
// popover beside the page, and a sheet where the account is only a picture.
export function Account() {
  const [open, setOpen] = useState<"popover" | "sheet" | null>(null)
  const [pwOpen, setPwOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const me = useMe()
  const tenants = useTenants()
  const name = me.data?.name || me.data?.email || "Account"
  const workspace = tenants.find((t) => t.active)?.name

  const panel = (
    <AccountPanel
      onDone={() => setOpen(null)}
      onChangePassword={() => {
        setOpen(null)
        setPwOpen(true)
      }}
    />
  )

  return (
    <>
      <Popover
        open={open === "popover"}
        onOpenChange={(isOpen) => {
          const width = triggerRef.current?.offsetWidth ?? 0
          setOpen(isOpen ? (width < 100 ? "sheet" : "popover") : null)
        }}
      >
        <PopoverTrigger asChild>
          <AccountCard
            ref={triggerRef}
            name={name}
            description={
              <span className="capitalize">
                {[me.data?.role, workspace].filter(Boolean).join(" · ")}
              </span>
            }
          />
        </PopoverTrigger>
        <PopoverContent
          aria-label="Account"
          side="top"
          align="start"
          className="max-h-(--radix-popover-content-available-height) w-(--radix-popover-trigger-width) gap-0 overflow-y-auto p-2"
        >
          {panel}
        </PopoverContent>
      </Popover>
      <Dialog
        open={open === "sheet"}
        onOpenChange={(isOpen) => !isOpen && setOpen(null)}
      >
        <DialogContent aria-describedby={undefined}>
          <DialogHeader>
            <DialogTitle>{name}</DialogTitle>
          </DialogHeader>
          <DialogBody className="px-2">{panel}</DialogBody>
        </DialogContent>
      </Dialog>
      <ChangePasswordDialog open={pwOpen} onOpenChange={setPwOpen} />
    </>
  )
}

function useTenants() {
  const q = useQuery({
    queryKey: ["tenants"],
    queryFn: () => account.tenants(),
  })
  return q.data?.tenants ?? []
}

const labelClasses =
  "px-3 pt-2 pb-1 text-[13px]/[18px] font-bold text-muted-foreground"

function AccountPanel({
  onDone,
  onChangePassword,
}: {
  onDone: () => void
  onChangePassword: () => void
}) {
  const navigate = useNavigate()
  const logout = useLogout()
  const switchTenant = useSwitchTenant()
  const tenants = useTenants()
  const { theme, setTheme } = useTheme()
  const go = (to: string) => {
    onDone()
    navigate(to)
  }

  return (
    <div className="relative flex flex-col gap-0.5">
      <HoverHighlight
        items="[data-row]"
        className="rounded-[var(--radius-row,18px)]"
      />
      {tenants.length > 0 && <h3 className={labelClasses}>Workspaces</h3>}
      {tenants.map((t) => (
        <Row
          key={t.tenant_id}
          aria-pressed={t.active}
          disabled={switchTenant.isPending}
          onClick={() =>
            t.active ? onDone() : switchTenant.mutate(t.tenant_id)
          }
        >
          <Avatar>
            <AvatarFallback>{initial(t.name)}</AvatarFallback>
          </Avatar>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate">{t.name}</span>
            <span className="text-[13px]/[18px] font-medium text-muted-foreground capitalize">
              {t.role}
            </span>
          </span>
          {t.active && (
            <HugeiconsIcon
              icon={Tick02Icon}
              strokeWidth={2}
              className="text-link"
            />
          )}
        </Row>
      ))}
      <h3 className={labelClasses}>Theme</h3>
      <Tabs
        value={theme}
        onValueChange={(value) => setTheme(value as typeof theme)}
        className="px-1 pb-2"
      >
        <TabsList aria-label="Theme" className="w-full">
          <TabsTrigger value="system">System</TabsTrigger>
          <TabsTrigger value="light">Light</TabsTrigger>
          <TabsTrigger value="dark">Dark</TabsTrigger>
        </TabsList>
      </Tabs>
      <Row icon={ServerStack01Icon} onClick={() => go("/fleet")}>
        Fleet
      </Row>
      <Row icon={UserMultiple02Icon} onClick={() => go("/members")}>
        Members
      </Row>
      <Row icon={DocumentValidationIcon} onClick={() => go("/audit")}>
        Audit log
      </Row>
      <Row icon={LockPasswordIcon} onClick={onChangePassword}>
        Change password
      </Row>
      <Row
        icon={Logout01Icon}
        className="text-danger"
        disabled={logout.isPending}
        onClick={() => logout.mutate()}
      >
        Log out
      </Row>
    </div>
  )
}

function Row({
  icon,
  className,
  children,
  ...props
}: React.ComponentProps<"button"> & { icon?: IconData; children: ReactNode }) {
  return (
    <button
      type="button"
      data-row
      className={cn(
        "relative flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-[var(--radius-row,18px)] px-3 py-2 text-start text-base/5 font-semibold inset-ring-ring outline-hidden focus-visible:inset-ring-2 disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-5 [&_svg]:shrink-0",
        className
      )}
      {...props}
    >
      {icon && <HugeiconsIcon icon={icon} strokeWidth={2} />}
      {children}
    </button>
  )
}
