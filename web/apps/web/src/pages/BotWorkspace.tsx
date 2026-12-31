import { useEffect, useMemo, useState, type ReactNode } from "react"
import { Link, useParams } from "react-router-dom"
import { useQuery } from "@tanstack/react-query"
import { HugeiconsIcon } from "@hugeicons/react"
import {
  Activity01Icon,
  BubbleChatIcon,
  DashboardSquare01Icon,
  DocumentValidationIcon,
  Settings02Icon,
} from "@hugeicons/core-free-icons"

import {
  Alert,
  AlertActions,
  AlertDescription,
  AlertTitle,
} from "@workspace/ui/components/alert"
import { BadgeCount } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import {
  SideCards,
  SideCardsLayout,
  SideCardsMain,
  SideMenu,
  SideMenuItem,
} from "@workspace/ui/components/side-cards"
import { Skeleton } from "@workspace/ui/components/skeleton"

import { bots, chat } from "@/lib/api"
import { useCanWrite } from "@/lib/auth"
import { BotSchemaContext } from "@/lib/botSchema"
import { useIconResolver, type IconData } from "@/lib/icons"
import { rememberBot } from "@/lib/lastBot"
import { Account } from "@/components/frame/Account"
import { BotSummaryCard } from "@/components/frame/BotSummaryCard"
import { Overview } from "@/components/overview/Overview"
import { errorText } from "@/lib/error"
import { EmptyCard, PageTitle } from "@/components/page"
import { AuditPanel } from "./AuditPanel"
import { ChatPanel } from "./ChatPanel"
import { EventTimeline } from "./EventTimeline"
import { ResourceList } from "./ResourceList"
import { SettingsPanel } from "./SettingsPanel"

type View = "home" | "chat" | "resource" | "events" | "settings" | "audit"

/** One row of the menu. */
interface Page {
  key: string
  label: string
  icon: IconData
  value?: ReactNode
  open: () => void
}

// Keyed by bot id: switching bots remounts the workspace, so the view starts
// fresh without a reset effect.
export function BotWorkspace() {
  const { id } = useParams<{ id: string }>()
  return <Workspace key={id} botId={id ?? ""} />
}

function Workspace({ botId }: { botId: string }) {
  const [view, setView] = useState<View>("home")
  // `seq` remounts the table, so filters given by a related link take effect
  // even when it points at the resource already open.
  const [opened, setOpened] = useState<{
    id: string
    filters?: Record<string, string>
    seq: number
  } | null>(null)
  const resId = opened?.id ?? null
  const openResource = (id: string, filters?: Record<string, string>) => {
    setOpened((prev) =>
      prev?.id === id && !prev.filters && !filters
        ? prev
        : { id, filters, seq: (prev?.seq ?? 0) + 1 }
    )
    setView("resource")
  }

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["bot-workspace", botId],
    queryFn: () => {
      if (!botId) throw new Error("Bot ID required")
      return bots.get(botId)
    },
    enabled: !!botId,
  })

  const bot = data?.bot
  useEffect(() => {
    if (bot) rememberBot(bot.id, bot.name)
  }, [bot])
  const schema = data?.schema
  // Messages are private: the panel refuses them to viewers, so hide the page.
  const canWrite = useCanWrite()
  const canChat = canWrite && !!schema?.chat && data?.bot.status === "active"
  const [peerId, setPeerId] = useState<string | null>(null)
  const botSchema = useMemo(
    () =>
      schema
        ? {
            botId,
            schema,
            openChat: canChat
              ? (userId: string) => {
                  setPeerId(userId)
                  setView("chat")
                }
              : undefined,
          }
        : null,
    [botId, schema, canChat]
  )
  const unread = useQuery({
    queryKey: ["chat", botId, "unread"],
    queryFn: () => chat.conversations(botId, { limit: "1" }),
    enabled: canChat,
    refetchInterval: 60_000,
    retry: false,
  }).data?.unread
  const resources = schema?.resources ?? []
  const resolveIcon = useIconResolver(resources.map((r) => r.icon))
  const dashboard = schema?.dashboard ?? []
  const eventDecls = schema?.events ?? []

  if (isLoading) return <WorkspaceLoading />

  if (isError || !bot) {
    return (
      <main className="mx-auto flex min-h-svh max-w-120 flex-col justify-center gap-4 p-4">
        <Alert variant="destructive">
          <AlertTitle>Bot not found</AlertTitle>
          <AlertDescription>
            {errorText(error, "The requested bot does not exist.")}
          </AlertDescription>
          <AlertActions>
            <Button asChild size="sm" variant="secondary">
              <Link to="/fleet">Go to Fleet</Link>
            </Button>
          </AlertActions>
        </Alert>
      </main>
    )
  }

  const isActive = bot.status === "active"
  const hasNav = isActive && !!schema && (resources.length > 0 || !!schema.chat)
  const activeResource = resId
    ? resources.find((r) => r.id === resId)
    : undefined

  const show = (view: View) => () => setView(view)
  const pages: Page[] = [
    {
      key: "home",
      label: "Overview",
      icon: DashboardSquare01Icon,
      open: show("home"),
    },
  ]
  if (canChat)
    pages.push({
      key: "chat",
      label: schema?.chat?.title || "Chat",
      icon: BubbleChatIcon,
      value: unread ? <BadgeCount count={unread} /> : undefined,
      open: show("chat"),
    })
  if (hasNav) {
    for (const res of resources)
      pages.push({
        key: `res:${res.id}`,
        label: res.title,
        icon: resolveIcon(res.icon),
        open: () => openResource(res.id),
      })
    pages.push(
      {
        key: "events",
        label: "Events",
        icon: Activity01Icon,
        open: show("events"),
      },
      {
        key: "audit",
        label: "Audit",
        icon: DocumentValidationIcon,
        open: show("audit"),
      }
    )
  }
  // Settings stays reachable for paused/pending bots (edit config, delete).
  pages.push({
    key: "settings",
    label: "Settings",
    icon: Settings02Icon,
    open: show("settings"),
  })
  const activeKey = view === "resource" ? `res:${resId}` : view

  return (
    <SideCardsLayout>
      <SideCards footer={<Account />}>
        <BotSummaryCard
          bot={bot}
          schemaVersion={schema?.version}
          headline={dashboard[0]}
          folded={view === "resource" || view === "chat"}
        />
        <SideMenu aria-label={`${bot.name} pages`}>
          {pages.map((page) => (
            <SideMenuItem
              key={page.key}
              asChild
              active={page.key === activeKey}
              icon={<HugeiconsIcon icon={page.icon} strokeWidth={2} />}
              value={page.value}
              className="w-full text-start"
            >
              <button type="button" title={page.label} onClick={page.open}>
                {page.label}
              </button>
            </SideMenuItem>
          ))}
        </SideMenu>
      </SideCards>

      <BotSchemaContext.Provider value={botSchema}>
        <SideCardsMain
          key={view === "resource" ? `${resId}:${opened?.seq}` : view}
        >
          {data?.rotating && (
            <Alert variant="warning">
              <AlertTitle>Secret rotation in progress</AlertTitle>
              <AlertDescription>
                The previous HMAC secret is still accepted for up to 24 hours.
              </AlertDescription>
              {view !== "settings" && (
                <AlertActions>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={show("settings")}
                  >
                    Open settings
                  </Button>
                </AlertActions>
              )}
            </Alert>
          )}
          {view === "settings" ? (
            <SettingsPanel
              botId={bot.id}
              bot={bot}
              settingsSchema={schema?.settings_schema}
              schemaVersion={schema?.version}
              rotating={data?.rotating}
            />
          ) : !isActive || !schema ? (
            <>
              <PageTitle title="Overview" />
              <EmptyCard
                title={`This bot is ${bot.status}`}
                action={
                  canWrite &&
                  bot.status === "pending" && (
                    <Button asChild>
                      <Link to={`/connect/${bot.id}`}>Continue setup</Link>
                    </Button>
                  )
                }
              >
                Metrics, events and resources appear once the bot is active with
                a schema.
              </EmptyCard>
            </>
          ) : view === "home" ? (
            <>
              <PageTitle title="Overview" />
              <Overview
                botId={bot.id}
                cards={dashboard}
                charts={schema.charts ?? []}
                eventDecls={eventDecls}
                actions={schema.global_actions ?? []}
                onOpen={setView}
              />
            </>
          ) : view === "chat" && canChat ? (
            <ChatPanel
              botId={bot.id}
              title={schema.chat?.title || "Chat"}
              peerId={peerId}
              onPeerChange={setPeerId}
            />
          ) : view === "events" ? (
            <EventTimeline botId={bot.id} events={eventDecls} />
          ) : view === "audit" ? (
            <AuditPanel botId={bot.id} botName={bot.name} />
          ) : activeResource ? (
            <ResourceList
              botId={bot.id}
              resource={activeResource}
              schemaHash={schema.name + schema.version}
              initialFilters={opened?.filters}
              onOpenResource={openResource}
            />
          ) : (
            <EmptyCard title="Unknown resource">
              Resource “{resId}” is not declared in the active schema.
            </EmptyCard>
          )}
        </SideCardsMain>
      </BotSchemaContext.Provider>
    </SideCardsLayout>
  )
}

function WorkspaceLoading() {
  return (
    <SideCardsLayout aria-busy>
      <SideCards>
        <Skeleton className="h-56 w-full shrink-0 rounded-3xl" />
        <Skeleton className="h-80 w-full rounded-3xl max-lg:h-13" />
      </SideCards>
      <SideCardsMain>
        <Skeleton className="h-9 w-48 rounded-full" />
        <Skeleton className="h-64 w-full rounded-3xl" />
      </SideCardsMain>
    </SideCardsLayout>
  )
}
