import { useEffect, useState } from "react"
import { useParams, useNavigate, Link } from "react-router-dom"
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import { HugeiconsIcon } from "@hugeicons/react"
import { ArrowLeft02Icon, Alert02Icon, Delete02Icon, Refresh01Icon } from "@hugeicons/core-free-icons"

import { Button } from "@workspace/ui/components/button"
import { Badge } from "@workspace/ui/components/badge"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { Alert, AlertTitle, AlertDescription } from "@workspace/ui/components/alert"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogClose,
} from "@workspace/ui/components/dialog"
import {
  Empty,
  EmptyHeader,
  EmptyTitle,
  EmptyDescription,
} from "@workspace/ui/components/empty"
import { toast } from "@workspace/ui/components/toast"
import { cn } from "@workspace/ui/lib/utils"

import { bots, ApiError } from "@/lib/api"
import { useCanWrite } from "@/lib/auth"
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

export function BotWorkspace() {
  const { id: botId, resourceId } = useParams<{ id: string; resourceId?: string }>()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const canWrite = useCanWrite()
  const [confirmDelete, setConfirmDelete] = useState(false)
  // Non-resource tab selection: null = show the active resource; otherwise one
  // of the fixed panels.
  const [extraTab, setExtraTab] = useState<null | "events" | "settings" | "audit">(null)

  const {
    data,
    isLoading,
    isError,
    error,
  } = useQuery({
    queryKey: ["bot-workspace", botId],
    queryFn: () => {
      if (!botId) throw new Error("Bot ID required")
      return bots.get(botId)
    },
    enabled: !!botId,
  })

  const del = useMutation({
    mutationFn: () => {
      if (!botId) throw new Error("Bot ID required")
      return bots.remove(botId)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["bots"] })
      toast.add({ title: `${bot?.name ?? "Bot"} deleted`, type: "success" })
      navigate("/", { replace: true })
    },
    onError: (e) => {
      toast.add({
        title: "Could not delete bot",
        description: e instanceof ApiError ? e.message : "Please try again.",
        type: "error",
      })
    },
  })

  const bot = data?.bot
  const schema = data?.schema
  const resources = schema?.resources ?? []
  const dashboard = schema?.dashboard ?? []
  const eventDecls = schema?.events ?? []

  // Active resource selection: either from URL path or first declared resource
  const activeResourceId = resourceId || (resources.length > 0 ? resources[0].id : null)
  const activeResource = resources.find((r) => r.id === activeResourceId)

  // Sync route if no resourceId in URL and resources exist
  useEffect(() => {
    if (!resourceId && botId && resources.length > 0) {
      navigate(`/bots/${botId}/resources/${resources[0].id}`, { replace: true })
    }
  }, [resourceId, botId, resources, navigate])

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
        <Link to="/">
          <Button variant="ghost" size="sm">
            <HugeiconsIcon icon={ArrowLeft02Icon} data-icon="inline-start" />
            Back to bots
          </Button>
        </Link>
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

  return (
    <div className="mx-auto flex min-h-svh max-w-5xl flex-col gap-6 p-6">
      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
        <div className="flex items-center gap-3">
          <Link to="/">
            <Button variant="ghost" size="sm">
              <HugeiconsIcon icon={ArrowLeft02Icon} data-icon="inline-start" />
              Bots
            </Button>
          </Link>
          <h1 className="text-lg font-semibold">{bot.name}</h1>
          <Badge variant={statusVariant(bot.status)}>{bot.status}</Badge>
          {data?.rotating && (
            <Badge
              variant="outline"
              className="gap-1 text-amber-600 dark:text-amber-500"
              title="Secret rotated in the last 24h — the previous secret is still accepted"
            >
              <HugeiconsIcon icon={Refresh01Icon} className="size-3" />
              Rotating
            </Badge>
          )}
        </div>

        <div className="flex items-center gap-3">
          <div className="text-xs font-mono text-muted-foreground truncate max-w-xs">
            {bot.base_url}
          </div>
          <Button
            variant="destructive"
            size="sm"
            disabled={!canWrite}
            title={!canWrite ? "Viewers cannot delete bots" : undefined}
            onClick={() => setConfirmDelete(true)}
          >
            <HugeiconsIcon icon={Delete02Icon} data-icon="inline-start" />
            Delete
          </Button>
        </div>
      </header>

      <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete {bot.name}?</DialogTitle>
            <DialogDescription>
              This permanently removes the bot, its schemas, and its stored
              credentials. This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
            <Button
              variant="destructive"
              disabled={del.isPending}
              onClick={() => del.mutate()}
            >
              {del.isPending ? "Deleting…" : "Delete bot"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* State checks for bot status & schema */}
      {bot.status !== "active" ? (
        <Alert>
          <HugeiconsIcon icon={Alert02Icon} data-icon="inline-start" />
          <AlertTitle>Bot is {bot.status}</AlertTitle>
          <AlertDescription>
            This bot is currently {bot.status}. Resource queries are only enabled when the bot is active.
          </AlertDescription>
        </Alert>
      ) : !schema ? (
        <Empty className="py-12 border border-dashed border-border rounded-lg">
          <EmptyHeader>
            <EmptyTitle>No active schema</EmptyTitle>
            <EmptyDescription>
              This bot does not have an active schema document configured yet.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : resources.length === 0 ? (
        <Empty className="py-12 border border-dashed border-border rounded-lg">
          <EmptyHeader>
            <EmptyTitle>No resources declared</EmptyTitle>
            <EmptyDescription>
              The active schema document contains zero resource definitions.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="flex flex-col gap-6">
          {/* Dashboard cards (schema.dashboard[]) above the tabs. */}
          {dashboard.length > 0 && bot.status === "active" && (
            <DashboardCards botId={bot.id} cards={dashboard} />
          )}

          {/* Dynamic Navigation Tabs — resource tabs + Events/Settings/Audit. */}
          <nav className="flex items-center gap-2 border-b border-border" aria-label="Resources">
            {resources.map((res) => {
              const isActive = extraTab === null && res.id === activeResourceId
              return (
                <button
                  key={res.id}
                  type="button"
                  onClick={() => {
                    setExtraTab(null)
                    navigate(`/bots/${bot.id}/resources/${res.id}`)
                  }}
                  className={cn(
                    "cursor-pointer border-b-2 px-3 py-2 text-sm font-medium transition-colors",
                    isActive
                      ? "border-primary text-foreground"
                      : "border-transparent text-muted-foreground hover:border-border hover:text-foreground"
                  )}
                >
                  {res.title}
                </button>
              )
            })}
            {([
              ["events", "Events"],
              ["settings", "Settings"],
              ["audit", "Audit"],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setExtraTab(key)}
                className={cn(
                  "cursor-pointer border-b-2 px-3 py-2 text-sm font-medium transition-colors",
                  extraTab === key
                    ? "border-primary text-foreground"
                    : "border-transparent text-muted-foreground hover:border-border hover:text-foreground"
                )}
              >
                {label}
              </button>
            ))}
          </nav>

          {/* Active view: fixed panel or the selected resource. */}
          {extraTab === "events" ? (
            <div key="events" className="t-fade">
              <EventTimeline botId={bot.id} events={eventDecls} />
            </div>
          ) : extraTab === "settings" ? (
            <div key="settings" className="t-fade">
              <SettingsPanel botId={bot.id} settingsSchema={schema.settings_schema} />
            </div>
          ) : extraTab === "audit" ? (
            <div key="audit" className="t-fade">
              <AuditPanel botId={bot.id} />
            </div>
          ) : (
            <div key={activeResourceId} className="t-fade">
              {activeResource ? (
                <ResourceList
                  botId={bot.id}
                  resource={activeResource}
                  schemaHash={schema.name + schema.version}
                />
              ) : (
                <Alert variant="destructive">
                  <AlertTitle>Unknown resource</AlertTitle>
                  <AlertDescription>
                    Resource <code>{activeResourceId}</code> is not declared in the active schema.
                  </AlertDescription>
                </Alert>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
