import { useEffect, useState } from "react"
import { useInfiniteQuery } from "@tanstack/react-query"
import { HugeiconsIcon } from "@hugeicons/react"
import { RefreshIcon, Search01Icon } from "@hugeicons/core-free-icons"

import { Avatar, AvatarFallback } from "@workspace/ui/components/avatar"
import { Button } from "@workspace/ui/components/button"
import { ChatList, ChatRow } from "@workspace/ui/components/chat-list"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@workspace/ui/components/input-group"
import { ScrollArea } from "@workspace/ui/components/scroll-area"
import { Spinner } from "@workspace/ui/components/spinner"
import { Tabs, TabsList, TabsTrigger } from "@workspace/ui/components/tabs"
import { cn } from "@workspace/ui/lib/utils"

import { chat } from "@/lib/api"
import { flatten, previewText, type Conversation } from "@/lib/chat"
import { initial } from "@/lib/text"
import { clock, dayLabel } from "@/lib/time"
import { Thread, type Draft } from "@/components/chat/Thread"
import { ErrorNotice } from "@/components/page"

const NO_DRAFT: Draft = { text: "", replyTo: null }

/** The built-in chat page (DECISIONS L52): conversations on the left, the open
 * one on the right; on a phone, one at a time. */
export function ChatPanel({
  botId,
  title,
  peerId,
  onPeerChange,
}: {
  botId: string
  title: string
  peerId: string | null
  onPeerChange: (id: string | null) => void
}) {
  const [typed, setTyped] = useState("")
  const [q, setQ] = useState("")
  const [filter, setFilter] = useState<"all" | "unread">("all")
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  useEffect(() => {
    const t = setTimeout(() => setQ(typed.trim()), 250)
    return () => clearTimeout(t)
  }, [typed])

  const list = useInfiniteQuery({
    queryKey: ["chat", botId, "list", q, filter],
    queryFn: ({ pageParam }) =>
      chat.conversations(botId, {
        limit: "30",
        ...(q ? { q } : {}),
        ...(filter === "unread" ? { unread: "1" } : {}),
        ...(pageParam ? { cursor: pageParam } : {}),
      }),
    initialPageParam: "",
    getNextPageParam: (last) => last.next_cursor || undefined,
    refetchInterval: (s) => 10_000 * (s.state.data?.pages.length ?? 1),
    placeholderData: (prev) => prev,
    retry: false,
  })
  const conversations = flatten(list.data?.pages)

  const unread = list.data?.pages[0]?.unread

  return (
    // As tall as the window: under the cards on a phone, beside them otherwise.
    <div className="flex h-[calc(100svh-9.75rem)] min-h-104 min-w-0 gap-4 @min-[60rem]/side-cards:h-[calc(100svh-3rem)]">
      <aside
        aria-label="Conversations"
        className={cn(
          "min-h-0 w-full min-w-0 flex-col gap-3 md:flex md:w-64 md:shrink-0 xl:w-76",
          peerId ? "hidden" : "flex"
        )}
      >
        <div className="flex min-h-9 items-center gap-2 ps-2">
          <h1 className="flex-1 truncate text-[17px]/5.5 font-bold">{title}</h1>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Refresh conversations"
            loading={list.isRefetching && !list.isFetchingNextPage}
            onClick={() => list.refetch()}
          >
            <HugeiconsIcon icon={RefreshIcon} strokeWidth={2} />
          </Button>
        </div>
        <InputGroup className="h-10 shrink-0 px-3">
          <InputGroupAddon>
            <HugeiconsIcon icon={Search01Icon} strokeWidth={2} />
          </InputGroupAddon>
          <InputGroupInput
            aria-label="Search people"
            placeholder="Search people"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
          />
        </InputGroup>
        <Tabs
          value={filter}
          onValueChange={(v) => setFilter(v === "unread" ? "unread" : "all")}
        >
          <TabsList aria-label="Which conversations" className="w-full">
            <TabsTrigger value="all">All</TabsTrigger>
            <TabsTrigger value="unread">
              Unread{unread ? ` ${unread}` : ""}
            </TabsTrigger>
          </TabsList>
        </Tabs>
        <ScrollArea
          className="-mx-1 min-h-0 flex-1"
          viewportClassName="overscroll-contain px-1 pb-3"
        >
          {list.isLoading ? (
            <div className="flex justify-center py-10">
              <Spinner className="size-6" />
            </div>
          ) : list.isError && conversations.length === 0 ? (
            <ErrorNotice
              title="Could not load conversations"
              error={list.error}
              onRetry={() => list.refetch()}
            />
          ) : conversations.length === 0 ? (
            <p className="px-3 py-6 text-center text-[15px]/5 font-medium text-muted-foreground">
              {q || filter === "unread"
                ? "Nothing matches."
                : "No one has written to the bot yet."}
            </p>
          ) : (
            <ChatList>
              {conversations.map((c) => (
                <ConversationRow
                  key={c.id}
                  conversation={c}
                  draft={drafts[c.id]?.text}
                  active={c.id === peerId}
                  onOpen={() => onPeerChange(c.id)}
                />
              ))}
            </ChatList>
          )}
          {list.hasNextPage && (
            <div className="flex justify-center py-2">
              <Button
                size="sm"
                variant="secondary"
                loading={list.isFetchingNextPage}
                onClick={() => list.fetchNextPage()}
              >
                Show more
              </Button>
            </div>
          )}
        </ScrollArea>
      </aside>
      {peerId ? (
        <Thread
          key={peerId}
          botId={botId}
          peerId={peerId}
          draft={drafts[peerId] ?? NO_DRAFT}
          onDraft={(change) =>
            setDrafts((all) => {
              const draft = all[peerId] ?? NO_DRAFT
              return { ...all, [peerId]: { ...draft, ...change(draft) } }
            })
          }
          onClose={() => onPeerChange(null)}
        />
      ) : (
        <p className="m-auto hidden text-[15px]/5 font-medium text-muted-foreground md:block">
          Pick a conversation.
        </p>
      )}
    </div>
  )
}

function ConversationRow({
  conversation: { id, name, last, unread },
  draft,
  active,
  onOpen,
}: {
  conversation: Conversation
  draft?: string
  active: boolean
  onOpen: () => void
}) {
  const label = name || id
  return (
    <ChatRow
      avatar={
        <Avatar size="lg">
          <AvatarFallback aria-hidden>{initial(label)}</AvatarFallback>
        </Avatar>
      }
      name={label}
      message={last ? previewText(last) : ""}
      sender={
        !last || last.from === "user"
          ? undefined
          : last.from === "bot"
            ? "Bot"
            : "You"
      }
      // While it is open, people see it in the field.
      draft={active ? undefined : draft || undefined}
      time={
        last
          ? dayLabel(last.at) === "Today"
            ? clock(last.at)
            : dayLabel(last.at)
          : undefined
      }
      unread={unread}
      active={active}
      onClick={onOpen}
    />
  )
}
