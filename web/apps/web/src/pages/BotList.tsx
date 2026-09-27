import { Link } from "react-router-dom"
import { useQuery } from "@tanstack/react-query"

import { Button } from "@workspace/ui/components/button"
import { Badge } from "@workspace/ui/components/badge"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@workspace/ui/components/empty"
import { Skeleton } from "@workspace/ui/components/skeleton"

import { api, type BotSummary } from "@/lib/api"
import { useLogout, useCanWrite } from "@/lib/auth"
import { useReveal } from "@/hooks/use-reveal"
import { ConnectBotWizard } from "@/pages/ConnectBotWizard"

// Map a bot status to a Badge variant. Semantic only — no raw colors.
function statusVariant(status: string): "secondary" | "outline" | "destructive" {
  if (status === "active") return "secondary"
  if (status === "archived") return "destructive"
  return "outline" // pending, paused
}

export function BotList() {
  const logout = useLogout()
  const canWrite = useCanWrite()
  const bots = useQuery<BotSummary[]>({
    queryKey: ["bots"],
    queryFn: () => api.get<BotSummary[]>("/admin/bots"),
  })

  return (
    <div className="mx-auto flex min-h-svh max-w-4xl flex-col gap-6 p-6">
      <header className="flex items-center justify-between">
        <h1 className="text-lg font-medium">Bots</h1>
        <div className="flex items-center gap-2">
          {canWrite && bots.data && bots.data.length > 0 && <ConnectBotWizard />}
          <Link to="/fleet">
            <Button variant="outline">Fleet</Button>
          </Link>
          <Button variant="outline" onClick={() => logout.mutate()}>
            Sign out
          </Button>
        </div>
      </header>

      {bots.isLoading ? (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      ) : bots.data && bots.data.length > 0 ? (
        <BotRows bots={bots.data} />
      ) : (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>No bots yet</EmptyTitle>
            <EmptyDescription>
              Connect your first bot to start operating it from BotMother.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            {canWrite ? (
              <ConnectBotWizard />
            ) : (
              <p className="text-xs text-muted-foreground">
                Ask an operator to connect a bot.
              </p>
            )}
          </EmptyContent>
        </Empty>
      )}
    </div>
  )
}

function BotRows({ bots }: { bots: BotSummary[] }) {
  const reveal = useReveal<HTMLDivElement>()
  return (
    <div ref={reveal} className="t-reveal flex flex-col gap-3">
      {bots.map((b) => (
        <Link
          key={b.id}
          to={`/bots/${b.id}`}
          className="flex items-center justify-between rounded-md border border-border p-4 transition-colors hover:bg-muted/50 cursor-pointer text-foreground"
        >
          <span className="font-medium">{b.name}</span>
          <Badge variant={statusVariant(b.status)}>{b.status}</Badge>
        </Link>
      ))}
    </div>
  )
}
