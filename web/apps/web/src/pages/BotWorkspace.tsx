import { useState } from "react"
import { useNavigate, useParams } from "react-router-dom"
import { useQuery } from "@tanstack/react-query"
import { HugeiconsIcon } from "@hugeicons/react"
import {
  Alert02Icon,
  Refresh01Icon,
  Notification03Icon,
  Settings02Icon,
  DocumentValidationIcon,
  DashboardSquare01Icon,
  ServerStack01Icon,
  UserGroupIcon,
  Files01Icon,
} from "@hugeicons/core-free-icons"

import { Badge } from "@workspace/ui/components/badge"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { Alert, AlertTitle, AlertDescription } from "@workspace/ui/components/alert"
import {
  Empty,
  EmptyHeader,
  EmptyTitle,
  EmptyDescription,
} from "@workspace/ui/components/empty"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
} from "@workspace/ui/components/sidebar"

import { bots, ApiError } from "@/lib/api"
import { resolveIcon } from "@/lib/icons"
import { BotSwitcher } from "@/components/BotSwitcher"
import { AccountMenu } from "@/components/AccountMenu"
import { ResourceList } from "./ResourceList"
import { EventTimeline } from "./EventTimeline"
import { SettingsPanel } from "./SettingsPanel"
import { AuditPanel } from "./AuditPanel"
import { DashboardCards } from "@/components/DashboardCards"

function statusVariant(status: string): "secondary" | "outline" | "destructive" {
  if (status === "active") return "secondary"
  if (status === "archived") return "destructive"
  return "outline" // pending, paused
}

type View = "home" | "resource" | "events" | "settings" | "audit"

// Tenant-wide pages, reachable from every bot's sidebar.
const WORKSPACE_LINKS = [
  ["/fleet", "Fleet", ServerStack01Icon],
  ["/members", "Members", UserGroupIcon],
  ["/audit", "Audit log", Files01Icon],
] as const

const OPS_PANELS = [
  ["events", "Events", Notification03Icon],
  ["settings", "Settings", Settings02Icon],
  ["audit", "Audit", DocumentValidationIcon],
] as const

export function BotWorkspace() {
  const { id: botId } = useParams<{ id: string }>()
  const navigate = useNavigate()
  // Landing view is Home (dashboard cards). Resource selection is tracked
  // locally rather than in the URL now that the sidebar owns navigation.
  const [view, setView] = useState<View>("home")
  const [resId, setResId] = useState<string | null>(null)

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["bot-workspace", botId],
    queryFn: () => {
      if (!botId) throw new Error("Bot ID required")
      return bots.get(botId)
    },
    enabled: !!botId,
  })

  const bot = data?.bot
  const schema = data?.schema
  const resources = schema?.resources ?? []
  const dashboard = schema?.dashboard ?? []
  const eventDecls = schema?.events ?? []

  if (isLoading) {
    return (
      <div className="mx-auto flex min-h-svh max-w-5xl flex-col gap-6 p-6">
        <div className="flex items-center gap-3">
          <Skeleton className="h-8 w-24" />
          <Skeleton className="h-8 w-40" />
        </div>
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  if (isError || !bot) {
    return (
      <div className="mx-auto flex min-h-svh max-w-5xl flex-col gap-6 p-6">
        <Alert variant="destructive">
          <HugeiconsIcon icon={Alert02Icon} data-icon="inline-start" />
          <AlertTitle>Bot not found</AlertTitle>
          <AlertDescription>
            {error instanceof ApiError ? error.message : "The requested bot does not exist."}
          </AlertDescription>
        </Alert>
      </div>
    )
  }

  const isActive = bot.status === "active"
  const hasNav = isActive && !!schema && resources.length > 0
  const activeResource = resId ? resources.find((r) => r.id === resId) : undefined

  return (
    <SidebarProvider>
      <Sidebar collapsible="icon">
        <SidebarHeader className="border-b border-sidebar-border">
          <BotSwitcher current={bot} />
        </SidebarHeader>

        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupContent>
              <SidebarMenu>
                <SidebarMenuItem>
                  <SidebarMenuButton
                    isActive={view === "home"}
                    tooltip="Home"
                    onClick={() => setView("home")}
                  >
                    <HugeiconsIcon icon={DashboardSquare01Icon} />
                    <span>Home</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>

          {hasNav && (
            <>
              <SidebarGroup>
                <SidebarGroupLabel>Resources</SidebarGroupLabel>
                <SidebarGroupContent>
                  <SidebarMenu>
                    {resources.map((res) => (
                      <SidebarMenuItem key={res.id}>
                        <SidebarMenuButton
                          isActive={view === "resource" && res.id === resId}
                          tooltip={res.title}
                          onClick={() => {
                            setResId(res.id)
                            setView("resource")
                          }}
                        >
                          <HugeiconsIcon icon={resolveIcon(res.icon)} />
                          <span>{res.title}</span>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    ))}
                  </SidebarMenu>
                </SidebarGroupContent>
              </SidebarGroup>

              <SidebarGroup>
                <SidebarGroupLabel>Operations</SidebarGroupLabel>
                <SidebarGroupContent>
                  <SidebarMenu>
                    {OPS_PANELS.map(([key, label, icon]) => (
                      <SidebarMenuItem key={key}>
                        <SidebarMenuButton
                          isActive={view === key}
                          tooltip={label}
                          onClick={() => setView(key as View)}
                        >
                          <HugeiconsIcon icon={icon} />
                          <span>{label}</span>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    ))}
                  </SidebarMenu>
                </SidebarGroupContent>
              </SidebarGroup>
            </>
          )}

          {/* Settings stays reachable even when the bot is not active, so an
              operator can edit config / delete a paused or pending bot. */}
          {!hasNav && (
            <SidebarGroup>
              <SidebarGroupLabel>Operations</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  <SidebarMenuItem>
                    <SidebarMenuButton
                      isActive={view === "settings"}
                      tooltip="Settings"
                      onClick={() => setView("settings")}
                    >
                      <HugeiconsIcon icon={Settings02Icon} />
                      <span>Settings</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          )}

          <SidebarGroup className="mt-auto">
            <SidebarGroupLabel>Workspace</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {WORKSPACE_LINKS.map(([to, label, icon]) => (
                  <SidebarMenuItem key={to}>
                    <SidebarMenuButton tooltip={label} onClick={() => navigate(to)}>
                      <HugeiconsIcon icon={icon} />
                      <span>{label}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>

        <SidebarFooter className="border-t border-sidebar-border">
          <div className="truncate px-2 font-mono text-[10px] text-muted-foreground group-data-[collapsible=icon]:hidden">
            {bot.base_url}
          </div>
          <AccountMenu />
        </SidebarFooter>
      </Sidebar>

      <SidebarInset>
        <header className="flex items-center gap-2 border-b border-border px-4 py-3">
          <SidebarTrigger />
          <h1 className="text-sm font-semibold">{bot.name}</h1>
          <Badge variant={statusVariant(bot.status)} className="h-4 px-1.5 text-[10px]">
            {bot.status}
          </Badge>
          {data?.rotating && (
            <Badge
              variant="outline"
              className="h-4 gap-0.5 px-1.5 text-[10px] text-amber-600 dark:text-amber-500"
              title="HMAC secret rotated in the last 24h — the previous secret is still accepted during the grace window"
            >
              <HugeiconsIcon icon={Refresh01Icon} className="size-2.5" />
              rotating
            </Badge>
          )}
        </header>

        <div className="flex flex-1 flex-col gap-6 p-6">
          {view === "home" ? (
            <div key="home" className="t-fade flex flex-col gap-6">
              <div>
                <h2 className="text-base font-semibold">{bot.name}</h2>
                <p className="text-sm text-muted-foreground">
                  Overview of this bot's key metrics.
                </p>
              </div>
              {isActive && dashboard.length > 0 ? (
                <DashboardCards botId={bot.id} cards={dashboard} />
              ) : (
                <Empty className="py-12 border border-dashed border-border rounded-lg">
                  <EmptyHeader>
                    <EmptyTitle>
                      {isActive ? "No dashboard cards" : `Bot is ${bot.status}`}
                    </EmptyTitle>
                    <EmptyDescription>
                      {isActive
                        ? "The active schema does not declare any dashboard cards."
                        : "Metrics are shown once the bot is active with a schema."}
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              )}
            </div>
          ) : view === "events" ? (
            <div key="events" className="t-fade">
              <EventTimeline botId={bot.id} events={eventDecls} />
            </div>
          ) : view === "settings" ? (
            <div key="settings" className="t-fade">
              <SettingsPanel
                botId={bot.id}
                bot={bot}
                settingsSchema={schema?.settings_schema}
              />
            </div>
          ) : view === "audit" ? (
            <div key="audit" className="t-fade">
              <AuditPanel botId={bot.id} />
            </div>
          ) : (
            <div key={resId ?? "resource"} className="t-fade">
              {!isActive || !schema ? (
                <Alert>
                  <HugeiconsIcon icon={Alert02Icon} data-icon="inline-start" />
                  <AlertTitle>Bot is {bot.status}</AlertTitle>
                  <AlertDescription>
                    Resource queries are only enabled when the bot is active with a schema.
                  </AlertDescription>
                </Alert>
              ) : activeResource ? (
                <ResourceList
                  botId={bot.id}
                  resource={activeResource}
                  schemaHash={schema.name + schema.version}
                />
              ) : (
                <Alert variant="destructive">
                  <AlertTitle>Unknown resource</AlertTitle>
                  <AlertDescription>
                    Resource <code>{resId}</code> is not declared in the active schema.
                  </AlertDescription>
                </Alert>
              )}
            </div>
          )}
        </div>
      </SidebarInset>
    </SidebarProvider>
  )
}
