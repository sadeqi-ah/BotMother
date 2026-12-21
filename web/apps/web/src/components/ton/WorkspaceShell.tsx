import { Suspense } from "react"
import { Outlet, useLocation, useNavigate } from "react-router-dom"
import { useQuery } from "@tanstack/react-query"
import { HugeiconsIcon } from "@hugeicons/react"
import {
  ArrowLeft01Icon,
  DocumentValidationIcon,
  ServerStack01Icon,
  UserMultiple02Icon,
} from "@hugeicons/core-free-icons"

import { account, bots, members } from "@/lib/api"
import { lastBot } from "@/lib/lastBot"
import { AccountCard } from "./AccountCard"
import { MobileTabs } from "./MobileTabs"
import { SlideMenu, type SlideItem } from "./SlideMenu"
import { SkeletonRows } from "./ui"
import { useTonBody } from "./useTonBody"

function initials(name: string) {
  const parts = name
    .trim()
    .split(/[\s-_]+/)
    .filter(Boolean)
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "?"
}

// WorkspaceShell: the sidebar for workspace-level pages (Figma "Workspace ·
// Fleet"). The bot card is replaced by a workspace card with a way back to the
// last bot, and the menu lists the workspace pages. It is a layout route: the
// sidebar stays mounted across /fleet, /members and /audit so the active blob
// slides between them instead of re-appearing.
export function WorkspaceShell() {
  useTonBody()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const active = pathname.slice(1)
  const tenants = useQuery({
    queryKey: ["tenants"],
    queryFn: () => account.tenants(),
  })
  const botList = useQuery({ queryKey: ["bots"], queryFn: () => bots.list() })
  const memberList = useQuery({
    queryKey: ["members"],
    queryFn: () => members.list(),
    retry: false,
  })

  const tenant = tenants.data?.tenants.find((t) => t.active)
  const nBots = botList.data?.length
  const nMembers = memberList.data?.members.length
  const back = lastBot()
  const backTarget =
    back && botList.data?.some((b) => b.id === back.id) ? back : null

  const caption = [
    "Workspace",
    nBots != null && `${nBots} bot${nBots === 1 ? "" : "s"}`,
    nMembers != null && `${nMembers} member${nMembers === 1 ? "" : "s"}`,
  ]
    .filter(Boolean)
    .join(" · ")

  const navItems: SlideItem[] = [
    {
      key: "fleet",
      label: "Fleet",
      icon: ServerStack01Icon,
      trailing:
        nBots != null ? `${nBots} bot${nBots === 1 ? "" : "s"}` : undefined,
      onSelect: () => navigate("/fleet"),
    },
    {
      key: "members",
      label: "Members",
      icon: UserMultiple02Icon,
      trailing: nMembers != null ? String(nMembers) : undefined,
      onSelect: () => navigate("/members"),
    },
    {
      key: "audit",
      label: "Audit log",
      icon: DocumentValidationIcon,
      trailing: "All bots",
      onSelect: () => navigate("/audit"),
    },
  ]

  return (
    <div className="ton min-h-svh">
      <div className="mx-auto flex max-w-[1280px] flex-col gap-4 p-4 lg:flex-row lg:p-8">
        <aside className="flex flex-col gap-3 lg:sticky lg:top-8 lg:h-[calc(100svh-4rem)] lg:w-[328px] lg:shrink-0">
          <section className="ton-card flex flex-col gap-3.5 p-4">
            <div className="flex items-center gap-3">
              <span
                className="ton-avatar !size-12 !text-[17px]"
                data-tone="blue"
              >
                {initials(tenant?.name ?? "")}
              </span>
              <div className="min-w-0">
                <div className="truncate text-[17px] font-semibold">
                  {tenant?.name ?? "Workspace"}
                </div>
                <div className="truncate text-xs text-[var(--ton-text-2)]">
                  {caption}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                navigate(backTarget ? `/bots/${backTarget.id}` : "/")
              }
              className="flex items-center gap-2 rounded-full bg-[var(--tk-surface)] py-2.5 pr-4 pl-3 text-left text-[15px] font-semibold text-[var(--tk-accent)] transition-colors hover:bg-[var(--tk-item-hover)]"
            >
              <HugeiconsIcon
                icon={ArrowLeft01Icon}
                className="size-[18px] shrink-0"
              />
              <span className="truncate">
                {backTarget ? `Back to ${backTarget.name}` : "All bots"}
              </span>
            </button>
          </section>

          <nav className="ton-card hidden shrink-0 overflow-hidden lg:block">
            <SlideMenu
              ariaLabel="Workspace"
              activeKey={active}
              items={navItems}
            />
          </nav>

          <div className="hidden flex-1 lg:block" />
          <div className="hidden lg:block">
            <AccountCard />
          </div>
        </aside>

        <MobileTabs
          ariaLabel="Workspace sections"
          items={navItems}
          activeKey={active}
          trailing={<AccountCard variant="avatar" />}
        />

        <main
          key={pathname}
          className="t-fade flex min-w-0 flex-1 flex-col gap-4"
        >
          {/* Page chunks load inside the shell, so the sidebar (and its slide
              blob) stays mounted while the next page's code arrives. */}
          <Suspense fallback={<SkeletonRows rows={8} />}>
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  )
}
