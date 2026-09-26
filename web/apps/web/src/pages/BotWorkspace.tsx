import { useEffect } from "react"
import { useParams, useNavigate, Link } from "react-router-dom"
import { useQuery } from "@tanstack/react-query"
import { HugeiconsIcon } from "@hugeicons/react"
import { ArrowLeft02Icon, Alert02Icon } from "@hugeicons/core-free-icons"

import { Button } from "@workspace/ui/components/button"
import { Badge } from "@workspace/ui/components/badge"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { Alert, AlertTitle, AlertDescription } from "@workspace/ui/components/alert"
import {
  Empty,
  EmptyHeader,
  EmptyTitle,
  EmptyDescription,
} from "@workspace/ui/components/empty"
import { cn } from "@workspace/ui/lib/utils"

import { bots, ApiError } from "@/lib/api"
import { ResourceList } from "./ResourceList"

function statusVariant(status: string): "secondary" | "outline" | "destructive" {
  if (status === "active") return "secondary"
  if (status === "archived") return "destructive"
  return "outline" // pending, paused
}

export function BotWorkspace() {
  const { id: botId, resourceId } = useParams<{ id: string; resourceId?: string }>()
  const navigate = useNavigate()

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

  const bot = data?.bot
  const schema = data?.schema
  const resources = schema?.resources ?? []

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
        </div>

        <div className="text-xs font-mono text-muted-foreground truncate max-w-xs">
          {bot.base_url}
        </div>
      </header>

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
          {/* Dynamic Navigation Tabs */}
          <nav className="flex items-center gap-2 border-b border-border" aria-label="Resources">
            {resources.map((res) => {
              const isActive = res.id === activeResourceId
              return (
                <button
                  key={res.id}
                  type="button"
                  onClick={() => navigate(`/bots/${bot.id}/resources/${res.id}`)}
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
          </nav>

          {/* Active Resource View */}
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
        </div>
      )}
    </div>
  )
}
