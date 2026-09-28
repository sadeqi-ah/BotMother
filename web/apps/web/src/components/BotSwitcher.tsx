import { useNavigate } from "react-router-dom"
import { useQuery } from "@tanstack/react-query"
import { HugeiconsIcon } from "@hugeicons/react"
import { UnfoldMoreIcon, PlusSignIcon, CheckmarkCircle02Icon } from "@hugeicons/core-free-icons"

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

import { bots, type BotSummary } from "@/lib/api"
import { resolveIcon } from "@/lib/icons"

// Team-switcher-style dropdown at the top of the sidebar. Lists every bot the
// operator can see and switches between them without leaving the workspace, so
// there is no separate bot-list page. "Connect a bot" is available via the
// standalone setup page (reached when no bot is selected / none exist).
export function BotSwitcher({ current }: { current: BotSummary | { id: string; name: string; icon: string; status: string } }) {
  const navigate = useNavigate()
  const list = useQuery<BotSummary[]>({
    queryKey: ["bots"],
    queryFn: () => bots.list(),
  })

  const all = list.data ?? []

  return (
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
            <div className="flex aspect-square size-8 shrink-0 items-center justify-center rounded-md bg-sidebar-primary text-sidebar-primary-foreground">
              <HugeiconsIcon icon={resolveIcon(current.icon)} className="size-4" />
            </div>
            <div className="flex min-w-0 flex-col text-left leading-tight">
              <span className="truncate text-sm font-semibold">{current.name}</span>
              <span className="truncate text-xs text-muted-foreground">{current.status}</span>
            </div>
            <HugeiconsIcon icon={UnfoldMoreIcon} className="ml-auto size-4 shrink-0" />
          </DropdownMenuTrigger>

          <DropdownMenuContent align="start" className="w-56">
            <DropdownMenuGroup>
              <DropdownMenuLabel className="text-xs text-muted-foreground">Bots</DropdownMenuLabel>
              {all.map((b) => (
                <DropdownMenuItem
                  key={b.id}
                  className="gap-2"
                  onClick={() => navigate(`/bots/${b.id}`)}
                >
                  <div className="flex size-6 items-center justify-center rounded-sm border border-border">
                    <HugeiconsIcon icon={resolveIcon(b.icon)} className="size-3.5" />
                  </div>
                  <span className="truncate">{b.name}</span>
                  {b.id === current.id && (
                    <HugeiconsIcon icon={CheckmarkCircle02Icon} className="ml-auto size-4 text-primary" />
                  )}
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem className="gap-2" onClick={() => navigate("/connect")}>
              <div className="flex size-6 items-center justify-center rounded-sm border border-dashed border-border">
                <HugeiconsIcon icon={PlusSignIcon} className="size-3.5" />
              </div>
              <span className="text-muted-foreground">Connect a bot</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}
