import { useQuery } from "@tanstack/react-query"

import { Button } from "@workspace/ui/components/button"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@workspace/ui/components/empty"
import { Skeleton } from "@workspace/ui/components/skeleton"

import { api, type BotSummary } from "@/lib/api"
import { useLogout } from "@/lib/auth"
import { useReveal } from "@/hooks/use-reveal"

export function BotList() {
  const logout = useLogout()
  const bots = useQuery<BotSummary[]>({
    queryKey: ["bots"],
    queryFn: () => api.get<BotSummary[]>("/admin/bots"),
  })

  return (
    <div className="mx-auto flex min-h-svh max-w-4xl flex-col gap-6 p-6">
      <header className="flex items-center justify-between">
        <h1 className="text-lg font-medium">Bots</h1>
        <Button variant="outline" size="sm" onClick={() => logout.mutate()}>
          Sign out
        </Button>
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
            <Button disabled>Connect a bot</Button>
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
        <div
          key={b.id}
          className="flex items-center justify-between rounded-md border border-border p-4"
        >
          <span className="font-medium">{b.name}</span>
          <span className="text-muted-foreground text-sm">{b.status}</span>
        </div>
      ))}
    </div>
  )
}
