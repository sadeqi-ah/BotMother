import { useState } from "react"
import { useMutation, useQuery } from "@tanstack/react-query"
import { HugeiconsIcon } from "@hugeicons/react"
import {
  CheckmarkCircle02Icon,
  LockPasswordIcon,
  Logout01Icon,
  UnfoldMoreIcon,
} from "@hugeicons/core-free-icons"

import { Input } from "@workspace/ui/components/input"
import {
  Field,
  FieldDescription,
  FieldLabel,
} from "@workspace/ui/components/field"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu"
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@workspace/ui/components/sidebar"
import { toast } from "@workspace/ui/components/toast"

import { account, ApiError } from "@/lib/api"
import { TonButton, TonDialog } from "@/components/ton/ui"
import { useLogout, useMe } from "@/lib/auth"

// Switching tenant reloads the app: the simplest way to guarantee no data from
// the previous tenant survives in the query cache or component state.
// eslint-disable-next-line react-refresh/only-export-components
export function useSwitchTenant() {
  return useMutation({
    mutationFn: (tenantId: string) => account.switchTenant(tenantId),
    onSuccess: () => window.location.assign("/"),
    onError: (e) =>
      toast.add({
        title: "Could not switch tenant",
        description: e instanceof ApiError ? e.message : "Please try again.",
        type: "error",
      }),
  })
}

// AccountMenu sits in the sidebar footer: identity, tenant switcher (L6/L36),
// password change, sign out.
export function AccountMenu() {
  const me = useMe()
  const logout = useLogout()
  const [pwOpen, setPwOpen] = useState(false)
  const tenants = useQuery({
    queryKey: ["tenants"],
    queryFn: () => account.tenants(),
  })

  const switchTenant = useSwitchTenant()

  const list = tenants.data?.tenants ?? []
  const active = list.find((t) => t.active)
  const label = me.data?.name || me.data?.email || "Account"
  const initial = label.charAt(0).toUpperCase()

  return (
    <>
      <SidebarMenu>
        <SidebarMenuItem>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <SidebarMenuButton
                  size="lg"
                  className="data-[popup-open]:bg-sidebar-accent data-[popup-open]:text-sidebar-accent-foreground"
                />
              }
            >
              <div className="flex aspect-square size-8 shrink-0 items-center justify-center rounded-md bg-sidebar-accent text-sm font-semibold">
                {initial}
              </div>
              <div className="flex min-w-0 flex-col text-left leading-tight">
                <span className="truncate text-sm font-medium">{label}</span>
                <span className="truncate text-xs text-muted-foreground">
                  {active ? `${active.name} · ` : ""}
                  {me.data?.role}
                </span>
              </div>
              <HugeiconsIcon
                icon={UnfoldMoreIcon}
                className="ml-auto size-4 shrink-0"
              />
            </DropdownMenuTrigger>

            <DropdownMenuContent align="start" side="top" className="w-60">
              {list.length > 1 && (
                <>
                  <DropdownMenuGroup>
                    <DropdownMenuLabel className="text-xs text-muted-foreground">
                      Tenants
                    </DropdownMenuLabel>
                    {list.map((t) => (
                      <DropdownMenuItem
                        key={t.tenant_id}
                        className="gap-2"
                        disabled={switchTenant.isPending}
                        onClick={() =>
                          !t.active && switchTenant.mutate(t.tenant_id)
                        }
                      >
                        <span className="truncate">{t.name}</span>
                        <span className="text-xs text-muted-foreground">
                          {t.role}
                        </span>
                        {t.active && (
                          <HugeiconsIcon
                            icon={CheckmarkCircle02Icon}
                            className="ml-auto size-4 text-primary"
                          />
                        )}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuGroup>
                  <DropdownMenuSeparator />
                </>
              )}
              <DropdownMenuItem
                className="gap-2"
                onClick={() => setPwOpen(true)}
              >
                <HugeiconsIcon icon={LockPasswordIcon} className="size-4" />
                Change password
              </DropdownMenuItem>
              <DropdownMenuItem
                className="gap-2"
                onClick={() => logout.mutate()}
              >
                <HugeiconsIcon icon={Logout01Icon} className="size-4" />
                Sign out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </SidebarMenuItem>
      </SidebarMenu>

      <ChangePasswordDialog open={pwOpen} onOpenChange={setPwOpen} />
    </>
  )
}

export function ChangePasswordDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
}) {
  const [current, setCurrent] = useState("")
  const [next, setNext] = useState("")
  const [confirm, setConfirm] = useState("")
  const mismatch = confirm.length > 0 && next !== confirm

  const close = (o: boolean) => {
    if (!o) {
      setCurrent("")
      setNext("")
      setConfirm("")
    }
    onOpenChange(o)
  }

  const change = useMutation({
    mutationFn: () => account.changePassword(current, next),
    onSuccess: () => {
      toast.add({ title: "Password changed", type: "success" })
      close(false)
    },
    onError: (e) =>
      toast.add({
        title: "Could not change password",
        description: e instanceof ApiError ? e.message : "Please try again.",
        type: "error",
      }),
  })

  const tooShort = next.length > 0 && next.length < 10

  return (
    <TonDialog
      open={open}
      onOpenChange={close}
      icon={LockPasswordIcon}
      title="Change password"
      description="You'll stay signed in on this device. Your current password is required."
      footer={
        <>
          <TonButton
            tone="ghost"
            onClick={() => close(false)}
            disabled={change.isPending}
          >
            Cancel
          </TonButton>
          <TonButton
            loading={change.isPending}
            tone="primary"
            type="submit"
            form="change-password"
            disabled={
              change.isPending || !current || next.length < 10 || mismatch
            }
          >
            Change password
          </TonButton>
        </>
      }
    >
      <form
        id="change-password"
        className="flex flex-col gap-3.5"
        onSubmit={(e) => {
          e.preventDefault()
          if (!mismatch) change.mutate()
        }}
      >
        <Field>
          <FieldLabel htmlFor="pw-current">Current password</FieldLabel>
          <Input
            id="pw-current"
            type="password"
            autoComplete="current-password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
          />
        </Field>
        <Field data-invalid={tooShort || undefined}>
          <FieldLabel htmlFor="pw-new">New password</FieldLabel>
          <Input
            id="pw-new"
            type="password"
            autoComplete="new-password"
            value={next}
            onChange={(e) => setNext(e.target.value)}
            aria-invalid={tooShort || undefined}
          />
          <FieldDescription>At least 10 characters.</FieldDescription>
        </Field>
        <Field data-invalid={mismatch || undefined}>
          <FieldLabel htmlFor="pw-confirm">Confirm new password</FieldLabel>
          <Input
            id="pw-confirm"
            type="password"
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            aria-invalid={mismatch || undefined}
          />
          {mismatch && (
            <FieldDescription>Passwords do not match.</FieldDescription>
          )}
        </Field>
      </form>
    </TonDialog>
  )
}
