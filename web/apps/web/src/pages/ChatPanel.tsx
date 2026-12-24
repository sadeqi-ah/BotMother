import { useEffect, useState } from "react"
import { useInfiniteQuery } from "@tanstack/react-query"
import { HugeiconsIcon } from "@hugeicons/react"
import { RefreshIcon, Search01Icon } from "@hugeicons/core-free-icons"

import { chat } from "@/lib/api"
import { flatten, previewText, type Conversation } from "@/lib/chat"
import { clock, dayLabel } from "@/lib/time"
import { Thread, type Draft } from "@/components/chat/Thread"
import { Segmented } from "@/components/ton/Segmented"
import {
  ErrorCard,
  PageHeader,
  TonButton,
  TonSpinner,
} from "@/components/ton/ui"

const FILTERS = [
  { value: "all" as const, label: "All" },
  { value: "unread" as const, label: "Unread" },
]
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

  return (
    <>
      <PageHeader
        title={title}
        subtitle={
          list.data
            ? `${list.data.pages[0].unread} unread conversation${list.data.pages[0].unread === 1 ? "" : "s"}`
            : undefined
        }
        actions={
          <button
            type="button"
            className="ton-iconbtn"
            aria-label="Refresh conversations"
            title="Refresh"
            onClick={() => list.refetch()}
          >
            <HugeiconsIcon
              icon={RefreshIcon}
              className={list.isRefetching ? "animate-spin" : undefined}
            />
          </button>
        }
      />
      <div className="ton-card flex h-[calc(100svh-11rem)] min-h-[26rem] overflow-hidden lg:h-[calc(100svh-8.5rem)]">
        <aside
          className={`min-h-0 w-full flex-col md:flex md:w-72 md:shrink-0 md:shadow-[inset_-0.5px_0_0_0_var(--tk-separator)] ${peerId ? "hidden" : "flex"}`}
        >
          <div className="flex flex-col gap-2 p-3">
            <label className="ton-search">
              <input
                placeholder="Search people"
                aria-label="Search people"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
              />
              <HugeiconsIcon icon={Search01Icon} />
            </label>
            <Segmented
              ariaLabel="Conversations"
              options={FILTERS}
              value={filter}
              onChange={setFilter}
            />
          </div>
          <div className="ton-scroll min-h-0 flex-1 overflow-y-auto px-2 pb-2">
            {list.isLoading ? (
              <div className="flex justify-center py-10">
                <TonSpinner />
              </div>
            ) : list.isError && conversations.length === 0 ? (
              <ErrorCard
                title="Could not load conversations"
                error={list.error}
                onRetry={() => list.refetch()}
              />
            ) : conversations.length === 0 ? (
              <p className="px-4 py-10 text-center text-sm text-[var(--ton-text-2)]">
                {q || filter === "unread"
                  ? "Nothing matches."
                  : "No one has written to the bot yet."}
              </p>
            ) : (
              conversations.map((c) => (
                <ConversationRow
                  key={c.id}
                  conversation={c}
                  active={c.id === peerId}
                  onOpen={() => onPeerChange(c.id)}
                />
              ))
            )}
            {list.hasNextPage && (
              <div className="flex justify-center py-2">
                <TonButton
                  size="s"
                  loading={list.isFetchingNextPage}
                  onClick={() => list.fetchNextPage()}
                >
                  Show more
                </TonButton>
              </div>
            )}
          </div>
        </aside>
        {peerId ? (
          <Thread
            key={peerId}
            botId={botId}
            peerId={peerId}
            draft={drafts[peerId] ?? NO_DRAFT}
            onDraft={(d) => setDrafts((all) => ({ ...all, [peerId]: d }))}
            onClose={() => onPeerChange(null)}
          />
        ) : (
          <p className="m-auto hidden text-sm text-[var(--ton-text-2)] md:block">
            Pick a conversation.
          </p>
        )}
      </div>
    </>
  )
}

function ConversationRow({
  conversation: c,
  active,
  onOpen,
}: {
  conversation: Conversation
  active: boolean
  onOpen: () => void
}) {
  const at = c.last?.at
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-current={active || undefined}
      className="flex w-full items-center gap-3 rounded-2xl px-2 py-2 text-left hover:bg-[var(--tk-fill)] aria-[current]:bg-[var(--tk-accent-bg)]"
    >
      <span className="ton-avatar" data-tone="blue" aria-hidden>
        {[...(c.name || c.id)][0]?.toUpperCase()}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          <span
            dir="auto"
            className="min-w-0 flex-1 truncate text-[15px] font-semibold"
          >
            {c.name || c.id}
          </span>
          {at && (
            <span className="shrink-0 text-xs text-[var(--ton-text-2)]">
              {dayLabel(at) === "Today" ? clock(at) : dayLabel(at)}
            </span>
          )}
        </span>
        <span className="flex items-center gap-2">
          <span
            dir="auto"
            className="min-w-0 flex-1 truncate text-[13px] text-[var(--ton-text-2)]"
          >
            {c.last && c.last.from !== "user" ? "You: " : ""}
            {c.last ? previewText(c.last) : ""}
          </span>
          {c.unread > 0 && (
            <span
              className="ton-tag shrink-0"
              data-tone="blue"
              aria-label={`${c.unread} unread`}
            >
              {c.unread > 99 ? "99+" : c.unread}
            </span>
          )}
        </span>
      </span>
    </button>
  )
}
