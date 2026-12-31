import { Suspense } from "react"
import { Link, Outlet, useLocation } from "react-router-dom"
import { useQuery } from "@tanstack/react-query"
import { HugeiconsIcon } from "@hugeicons/react"
import {
  DocumentValidationIcon,
  ServerStack01Icon,
  UserMultiple02Icon,
} from "@hugeicons/core-free-icons"

import { Avatar, AvatarFallback } from "@workspace/ui/components/avatar"
import { Button } from "@workspace/ui/components/button"
import { Card } from "@workspace/ui/components/card"
import {
  SideCards,
  SideCardsLayout,
  SideCardsMain,
  SideMenu,
  SideMenuItem,
} from "@workspace/ui/components/side-cards"

import { account, bots, members } from "@/lib/api"
import { lastBot } from "@/lib/lastBot"
import { initial, plural } from "@/lib/text"
import { LoadingRows } from "@/components/page"
import { Account } from "./Account"

// The frame of the workspace pages. A layout route, so the side cards stay
// while the pages change and the mark in the menu slides between them.
export function WorkspaceFrame() {
  const { pathname } = useLocation()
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

  const name = tenants.data?.tenants.find((t) => t.active)?.name ?? "Workspace"
  const nBots = botList.data?.length
  const nMembers = memberList.data?.members.length
  const last = lastBot()
  const back = botList.data?.some((b) => b.id === last?.id) ? last : null

  const pages = [
    {
      to: "/fleet",
      label: "Fleet",
      icon: ServerStack01Icon,
      value: nBots,
    },
    {
      to: "/members",
      label: "Members",
      icon: UserMultiple02Icon,
      value: nMembers,
    },
    { to: "/audit", label: "Audit log", icon: DocumentValidationIcon },
  ]

  return (
    <SideCardsLayout>
      <SideCards footer={<Account />}>
        <Card className="w-full shrink-0 rounded-[calc(var(--radius-card,24px)+2px)] px-4">
          <div className="flex items-center gap-3">
            <Avatar size="lg">
              <AvatarFallback>{initial(name)}</AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <div className="truncate text-[17px]/5 font-bold">{name}</div>
              <div className="truncate text-[13px]/[18px] font-medium text-muted-foreground">
                {[
                  nBots != null && plural(nBots, "bot"),
                  nMembers != null && plural(nMembers, "member"),
                ]
                  .filter(Boolean)
                  .join(" · ") || "Workspace"}
              </div>
            </div>
          </div>
          <Button asChild size="sm" variant="secondary">
            <Link to={back ? `/bots/${back.id}` : "/"}>
              <span className="truncate">
                {back ? `Back to ${back.name}` : "All bots"}
              </span>
            </Link>
          </Button>
        </Card>
        <SideMenu>
          {pages.map((page) => (
            <SideMenuItem
              key={page.to}
              asChild
              active={pathname === page.to}
              icon={<HugeiconsIcon icon={page.icon} strokeWidth={2} />}
              value={page.value}
            >
              <Link to={page.to}>{page.label}</Link>
            </SideMenuItem>
          ))}
        </SideMenu>
      </SideCards>
      <SideCardsMain>
        {/* The code of a page loads in here, so the side cards stay. */}
        <Suspense fallback={<LoadingRows rows={8} />}>
          <Outlet />
        </Suspense>
      </SideCardsMain>
    </SideCardsLayout>
  )
}
