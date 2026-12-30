import { useQuery } from "@tanstack/react-query"
import { Link, Navigate } from "react-router-dom"
import { HugeiconsIcon } from "@hugeicons/react"
import { PlusSignIcon } from "@hugeicons/core-free-icons"

import { Button } from "@workspace/ui/components/button"
import { Card } from "@workspace/ui/components/card"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@workspace/ui/components/empty"
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemSection,
  ItemSectionLabel,
  ItemTitle,
} from "@workspace/ui/components/item"
import { Spinner } from "@workspace/ui/components/spinner"

import { account, bots } from "@/lib/api"
import { useCanWrite, useLogout, useSwitchTenant } from "@/lib/auth"
import { initial } from "@/lib/text"
import { BotMotherMark } from "@/components/BotMotherMark"
import { ErrorNotice } from "@/components/page"

// Root gate. There is no standalone bot-list page: switching between bots
// happens inside the workspace. So the root route only decides where to land:
//   - no bots  -> standalone setup screen (Connect a bot), no side cards
//   - has bots -> redirect straight into the first bot's workspace
export function BotList() {
  const logout = useLogout()
  const canWrite = useCanWrite()
  const list = useQuery({ queryKey: ["bots"], queryFn: () => bots.list() })
  // This screen has no account card, so it must offer the other workspaces
  // itself — otherwise a user who switches into an empty one can only sign out.
  const tenants = useQuery({
    queryKey: ["tenants"],
    queryFn: () => account.tenants(),
  })
  const switchTenant = useSwitchTenant()
  const others = (tenants.data?.tenants ?? []).filter((t) => !t.active)

  if (list.isLoading) {
    return (
      <div className="flex min-h-svh items-center justify-center">
        <Spinner className="size-7 text-muted-foreground" />
      </div>
    )
  }

  if (list.data && list.data.length > 0) {
    return <Navigate to={`/bots/${list.data[0].id}`} replace />
  }

  return (
    <main className="flex min-h-svh items-center justify-center p-4">
      <div className="flex w-full max-w-105 flex-col gap-4">
        {list.isError ? (
          <ErrorNotice
            title="Could not load your bots"
            error={list.error}
            onRetry={() => list.refetch()}
          />
        ) : (
          <Card>
            <Empty>
              <BotMotherMark className="size-16" />
              <EmptyHeader>
                <EmptyTitle>Connect your first bot</EmptyTitle>
                <EmptyDescription>
                  {canWrite
                    ? "BotMother operates bots that run elsewhere. Register one to start."
                    : "Ask an operator of this workspace to connect a bot."}
                </EmptyDescription>
              </EmptyHeader>
              {canWrite && (
                <Button asChild>
                  <Link to="/connect">
                    <HugeiconsIcon icon={PlusSignIcon} strokeWidth={2} />
                    Connect a bot
                  </Link>
                </Button>
              )}
            </Empty>
          </Card>
        )}

        {others.length > 0 && (
          <ItemSection>
            <ItemSectionLabel>Or switch workspace</ItemSectionLabel>
            <ItemGroup>
              {others.map((t) => (
                <Item key={t.tenant_id} asChild>
                  <button
                    type="button"
                    disabled={switchTenant.isPending}
                    onClick={() => switchTenant.mutate(t.tenant_id)}
                  >
                    <ItemMedia variant="image">{initial(t.name)}</ItemMedia>
                    <ItemContent>
                      <ItemTitle>{t.name}</ItemTitle>
                      <ItemDescription className="capitalize">
                        {t.role}
                      </ItemDescription>
                    </ItemContent>
                  </button>
                </Item>
              ))}
            </ItemGroup>
          </ItemSection>
        )}

        <Button
          variant="ghost"
          size="sm"
          className="self-center"
          loading={logout.isPending}
          onClick={() => logout.mutate()}
        >
          Log out
        </Button>
      </div>
    </main>
  )
}
