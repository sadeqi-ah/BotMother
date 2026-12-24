import { useEffect, useMemo, useRef, useState } from "react"
import { useParams } from "react-router-dom"
import { useQuery } from "@tanstack/react-query"
import { HugeiconsIcon } from "@hugeicons/react"
import {
  Activity01Icon,
  Alert02Icon,
  ArrowDown01Icon,
  ArrowRight01Icon,
  ArrowUp01Icon,
  BubbleChatIcon,
  DashboardSquare01Icon,
  DocumentValidationIcon,
  Settings02Icon,
} from "@hugeicons/core-free-icons"

import { Skeleton } from "@workspace/ui/components/skeleton"
import {
  Alert,
  AlertTitle,
  AlertDescription,
} from "@workspace/ui/components/alert"

import { bots, chat, ApiError } from "@/lib/api"
import { useCanWrite } from "@/lib/auth"
import { useIconResolver } from "@/lib/icons"
import { BotCard } from "@/components/ton/BotCard"
import { MobileTabs } from "@/components/ton/MobileTabs"
import { AccountCard } from "@/components/ton/AccountCard"
import { Overview } from "@/components/ton/Overview"
import { SlideMenu, type SlideItem } from "@/components/ton/SlideMenu"
import { ResourceList } from "./ResourceList"
import { EventTimeline } from "./EventTimeline"
import { SettingsPanel } from "./SettingsPanel"
import { AuditPanel } from "./AuditPanel"
import { ChatPanel } from "./ChatPanel"
import { EmptyCard } from "@/components/ton/ui"
import { useTonBody } from "@/components/ton/useTonBody"
import { rememberBot } from "@/lib/lastBot"
import { BotSchemaContext } from "@/lib/botSchema"

type View = "home" | "chat" | "resource" | "events" | "settings" | "audit"

/** Above this many resources the menu goes compact and folds the tail. */
const RESOURCE_FOLD = 6
/** Collapse the bot card only if the menu still overflows afterwards (no flicker). */
const CARD_SAVING = 136

function useExpanded(botId: string) {
  const key = `botmother.nav.expanded.${botId}`
  const [override, setOverride] = useState<boolean | null>(null)
  const expanded = override ?? localStorage.getItem(key) === "1"
  const set = (v: boolean) => {
    setOverride(v)
    localStorage.setItem(key, v ? "1" : "0")
  }
  return [expanded, set] as const
}

// Keyed by bot id: switching bots remounts the workspace, so view, fold state
// and the collapsed card all start fresh without a reset effect.
export function BotWorkspace() {
  const { id } = useParams<{ id: string }>()
  return <Workspace key={id} botId={id ?? ""} />
}

function Workspace({ botId }: { botId: string }) {
  useTonBody()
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
  const [expanded, setExpanded] = useExpanded(botId)
  const [collapsed, setCollapsed] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)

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
  const canChat =
    useCanWrite() && !!schema?.chat && data?.bot.status === "active"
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

  const onMenuScroll = () => {
    const el = scrollRef.current
    if (!el) return
    if (
      !collapsed &&
      el.scrollTop > 24 &&
      el.scrollHeight - el.clientHeight > CARD_SAVING + 24
    )
      setCollapsed(true)
    else if (collapsed && el.scrollTop <= 0) setCollapsed(false)
  }

  if (isLoading) {
    return (
      <div className="ton flex min-h-svh gap-4 p-8">
        <div className="flex w-[328px] flex-col gap-3">
          <Skeleton className="h-[196px] rounded-3xl bg-[var(--ton-card)]" />
          <Skeleton className="h-80 rounded-3xl bg-[var(--ton-card)]" />
        </div>
        <Skeleton className="h-64 flex-1 rounded-3xl bg-[var(--ton-card)]" />
      </div>
    )
  }

  if (isError || !bot) {
    return (
      <div className="ton min-h-svh p-8">
        <Alert variant="destructive" className="mx-auto max-w-xl">
          <HugeiconsIcon icon={Alert02Icon} data-icon="inline-start" />
          <AlertTitle>Bot not found</AlertTitle>
          <AlertDescription>
            {error instanceof ApiError
              ? error.message
              : "The requested bot does not exist."}
          </AlertDescription>
        </Alert>
      </div>
    )
  }

  const isActive = bot.status === "active"
  const hasNav = isActive && !!schema && (resources.length > 0 || !!schema.chat)
  const activeResource = resId
    ? resources.find((r) => r.id === resId)
    : undefined

  // ---- menu items: Overview, schema resources, then operations ----------
  const many = resources.length > RESOURCE_FOLD
  const activeIdx = resources.findIndex(
    (r) => view === "resource" && r.id === resId
  )
  // Never fold away the resource that is currently open.
  const showAll = !many || expanded || activeIdx >= RESOURCE_FOLD
  const visible = showAll ? resources : resources.slice(0, RESOURCE_FOLD)

  const items: SlideItem[] = [
    {
      key: "home",
      label: "Overview",
      icon: DashboardSquare01Icon,
      onSelect: () => setView("home"),
    },
  ]
  if (canChat)
    items.push({
      key: "chat",
      label: schema?.chat?.title || "Chat",
      icon: BubbleChatIcon,
      trailing: unread ? (
        <span className="ton-tag" data-tone="blue">
          {unread}
        </span>
      ) : undefined,
      onSelect: () => setView("chat"),
    })
  const resItem = (res: (typeof resources)[number]): SlideItem => ({
    key: `res:${res.id}`,
    label: res.title,
    title: res.title,
    icon: resolveIcon(res.icon),
    onSelect: () => openResource(res.id),
  })
  if (hasNav) {
    for (const res of visible) items.push(resItem(res))
    if (many && activeIdx < RESOURCE_FOLD) {
      items.push(
        expanded
          ? {
              key: "fold",
              label: "Show less",
              icon: ArrowUp01Icon,
              tone: "accent",
              onSelect: () => setExpanded(false),
            }
          : {
              key: "fold",
              label: `Show ${resources.length - RESOURCE_FOLD} more`,
              icon: ArrowDown01Icon,
              tone: "accent",
              onSelect: () => setExpanded(true),
            }
      )
    }
    items.push(
      {
        key: "events",
        label: "Events",
        icon: Activity01Icon,
        onSelect: () => setView("events"),
      },
      {
        key: "audit",
        label: "Audit",
        icon: DocumentValidationIcon,
        onSelect: () => setView("audit"),
      }
    )
  }
  // Settings stays reachable for paused/pending bots (edit config, delete).
  items.push({
    key: "settings",
    label: "Settings",
    icon: Settings02Icon,
    onSelect: () => setView("settings"),
  })

  const activeKey = view === "resource" ? `res:${resId}` : view
  // The mobile tab bar scrolls, so it lists every resource and drops the fold row.
  const mobileItems = hasNav
    ? [
        ...items.filter((it) => ["home", "chat"].includes(it.key)),
        ...resources.map(resItem),
        ...items.filter((it) =>
          ["events", "audit", "settings"].includes(it.key)
        ),
      ]
    : items

  return (
    <div className="ton min-h-svh">
      <div className="mx-auto flex max-w-[1280px] flex-col gap-4 p-4 lg:flex-row lg:p-8">
        <aside className="flex flex-col gap-3 lg:sticky lg:top-8 lg:h-[calc(100svh-4rem)] lg:w-[328px] lg:shrink-0">
          <BotCard
            bot={bot}
            schemaVersion={schema?.version}
            headline={dashboard[0]}
            collapsed={collapsed}
          />

          <div
            ref={scrollRef}
            onScroll={onMenuScroll}
            className={`ton-scroll min-h-0 flex-1 flex-col gap-3 overflow-y-auto ${data?.rotating ? "flex" : "hidden lg:flex"}`}
          >
            {data?.rotating && (
              <button
                type="button"
                onClick={() => setView("settings")}
                className="flex shrink-0 items-center gap-3 rounded-3xl px-3.5 py-[11px] text-left text-[#1a1200]"
                style={{ background: "var(--ton-warn)" }}
                title="The previous HMAC secret is still accepted during the 24h grace window"
              >
                <HugeiconsIcon
                  icon={Alert02Icon}
                  className="size-[22px] shrink-0"
                />
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-semibold">
                    Secret rotation in progress
                  </span>
                  <span className="block truncate text-xs opacity-80">
                    Previous secret still accepted for up to 24h
                  </span>
                </span>
                <HugeiconsIcon
                  icon={ArrowRight01Icon}
                  className="size-[18px] shrink-0"
                />
              </button>
            )}

            <nav className="ton-card hidden shrink-0 overflow-hidden lg:block">
              <SlideMenu
                ariaLabel={`${bot.name} navigation`}
                items={items}
                activeKey={activeKey}
                compact={many}
              />
            </nav>
          </div>

          <div className="hidden lg:block">
            <AccountCard />
          </div>
        </aside>

        <MobileTabs
          ariaLabel={`${bot.name} sections`}
          items={mobileItems}
          activeKey={activeKey}
          trailing={<AccountCard variant="avatar" />}
        />

        <BotSchemaContext.Provider value={botSchema}>
          <main className="min-w-0 flex-1">
            {view === "home" ? (
              <div key="home" className="t-fade">
                {isActive && schema ? (
                  <Overview
                    botId={bot.id}
                    cards={dashboard}
                    charts={schema.charts ?? []}
                    eventDecls={eventDecls}
                    actions={schema.global_actions ?? []}
                    onOpen={(v) => setView(v)}
                  />
                ) : (
                  <div className="ton-card px-6 py-16 text-center">
                    <div className="text-base font-semibold capitalize">
                      Bot is {bot.status}
                    </div>
                    <p className="mt-1 text-sm text-[var(--ton-text-2)]">
                      Metrics, events and resources appear once the bot is
                      active with a schema.
                    </p>
                  </div>
                )}
              </div>
            ) : (
              <div
                key={view === "resource" ? `${resId}:${opened?.seq}` : view}
                className="t-fade flex flex-col gap-4"
              >
                {view === "chat" && canChat ? (
                  <ChatPanel
                    botId={bot.id}
                    title={schema?.chat?.title || "Chat"}
                    peerId={peerId}
                    onPeerChange={setPeerId}
                  />
                ) : view === "events" ? (
                  <EventTimeline botId={bot.id} events={eventDecls} />
                ) : view === "settings" ? (
                  <SettingsPanel
                    botId={bot.id}
                    bot={bot}
                    settingsSchema={schema?.settings_schema}
                    schemaVersion={schema?.version}
                  />
                ) : view === "audit" ? (
                  <AuditPanel botId={bot.id} botName={bot.name} />
                ) : !isActive || !schema ? (
                  <EmptyCard title={`Bot is ${bot.status}`}>
                    Resource queries are only enabled when the bot is active
                    with a schema.
                  </EmptyCard>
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
              </div>
            )}
          </main>
        </BotSchemaContext.Provider>
      </div>
    </div>
  )
}
