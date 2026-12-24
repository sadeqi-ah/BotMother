import { useEffect, useRef, useState } from "react"
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"
import { HugeiconsIcon } from "@hugeicons/react"
import {
  ArrowLeft01Icon,
  ArrowTurnBackwardIcon,
  Cancel01Icon,
  Clock01Icon,
  Delete02Icon,
  RefreshIcon,
  SentIcon,
} from "@hugeicons/core-free-icons"

import { toast } from "@workspace/ui/components/toast"

import { ApiError, chat } from "@/lib/api"
import {
  flatten,
  kindLabel,
  previewText,
  type ChatFrom,
  type ChatMessage,
  type Conversation,
} from "@/lib/chat"
import { useIdempotencyKey } from "@/lib/idempotency"
import { clock, dayLabel } from "@/lib/time"
import { UserHoverCard } from "@/components/UserHoverCard"
import {
  ErrorCard,
  TonButton,
  TonDialog,
  TonSpinner,
} from "@/components/ton/ui"
import { ChatMedia } from "./ChatMedia"

const PAGE = "50"
const MAX_TEXT = 4096
const POLL = 5_000
/** The most messages the panel deletes in one request. */
const MAX_DELETE = 200

const errorText = (e: unknown) =>
  e instanceof ApiError ? e.message : "Please try again."

export interface Draft {
  text: string
  replyTo: ChatMessage | null
}

/** One conversation. Mounted per peer (keyed), so its state starts fresh; the
 * draft lives in the parent and survives switching. */
export function Thread({
  botId,
  peerId,
  draft,
  onDraft,
  onClose,
}: {
  botId: string
  peerId: string
  draft: Draft
  onDraft: (d: Draft) => void
  onClose: () => void
}) {
  const qc = useQueryClient()
  const peer = useQuery({
    queryKey: ["chat", botId, "peer", peerId],
    queryFn: () => chat.conversation(botId, peerId),
    refetchInterval: POLL * 3,
    retry: false,
  })
  const query = useInfiniteQuery({
    queryKey: ["chat", botId, "messages", peerId],
    queryFn: ({ pageParam }) =>
      chat.messages(botId, peerId, {
        limit: PAGE,
        ...(pageParam ? { cursor: pageParam } : {}),
      }),
    initialPageParam: "",
    getNextPageParam: (last) => last.next_cursor || undefined,
    // A refetch reloads every page that was opened, so slow down with them.
    refetchInterval: (q) => POLL * (q.state.data?.pages.length ?? 1),
    retry: false,
  })
  const messages = flatten(query.data?.pages) // newest first
  const [selected, setSelected] = useState<Set<string> | null>(null)
  const [confirm, setConfirm] = useState<"messages" | "conversation" | null>(
    null
  )
  const refresh = () => qc.invalidateQueries({ queryKey: ["chat", botId] })

  // Seen as soon as it is on screen in a visible tab. Sent once per message,
  // whatever the unread count says: that count is polled and lags behind.
  const newest = messages.find((m) => m.from === "user")?.id
  const marked = useRef("")
  useEffect(() => {
    if (!newest || marked.current === newest) return
    if (document.visibilityState !== "visible") return
    marked.current = newest
    chat
      .markRead(botId, peerId, newest)
      .then(() => qc.invalidateQueries({ queryKey: ["chat", botId] }))
      .catch(() => {
        marked.current = "" // the next poll tries again
      })
  }, [botId, peerId, newest, qc, peer.dataUpdatedAt])

  const remove = useMutation({
    mutationFn: () =>
      confirm === "conversation"
        ? chat.deleteConversation(botId, peerId)
        : chat.deleteMessages(botId, peerId, [...(selected ?? [])]),
    onSuccess: () => {
      const all = confirm === "conversation"
      setConfirm(null)
      setSelected(null)
      void refresh()
      if (all) onClose()
    },
    onError: (e) =>
      toast.add({
        title: "Could not delete",
        description: errorText(e),
        type: "error",
      }),
  })

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else if (next.size < MAX_DELETE) next.add(id)
      return next
    })

  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="flex items-center gap-3 px-4 py-3 shadow-[inset_0_-0.5px_0_0_var(--tk-separator)]">
        <button
          type="button"
          className="ton-iconbtn md:!hidden"
          aria-label="Back to conversations"
          onClick={onClose}
        >
          <HugeiconsIcon icon={ArrowLeft01Icon} />
        </button>
        <PeerTitle id={peerId} peer={peer.data} />
        <button
          type="button"
          className="ton-iconbtn shrink-0"
          aria-label="Refresh"
          title="Refresh"
          onClick={refresh}
        >
          <HugeiconsIcon
            icon={RefreshIcon}
            className={query.isRefetching ? "animate-spin" : undefined}
          />
        </button>
        <button
          type="button"
          className="ton-iconbtn shrink-0"
          aria-label="Delete conversation"
          title="Delete conversation"
          disabled={messages.length === 0}
          onClick={() => setConfirm("conversation")}
        >
          <HugeiconsIcon icon={Delete02Icon} />
        </button>
      </header>

      {/* Reversed, so the browser keeps the view at the newest message. */}
      <div
        className="ton-scroll flex min-h-0 flex-1 flex-col-reverse gap-1.5 overflow-y-auto px-4 py-3"
        role="log"
        aria-label="Messages"
      >
        {query.isLoading ? (
          <div className="m-auto">
            <TonSpinner />
          </div>
        ) : query.isError && messages.length === 0 ? (
          <div className="m-auto w-full max-w-md">
            <ErrorCard
              title="Could not load messages"
              error={query.error}
              onRetry={() => query.refetch()}
            />
          </div>
        ) : messages.length === 0 ? (
          <p className="m-auto text-sm text-[var(--ton-text-2)]">
            No messages yet.
          </p>
        ) : (
          messages.flatMap((m, i) => {
            const older = messages[i + 1]
            const row = (
              <Bubble
                key={m.id}
                botId={botId}
                message={m}
                selected={selected?.has(m.id)}
                onToggle={() => toggle(m.id)}
                selecting={selected !== null}
                onReply={() => onDraft({ ...draft, replyTo: m })}
              />
            )
            if (older && dayLabel(older.at) === dayLabel(m.at)) return [row]
            // Reversed column: what comes after a row is drawn above it.
            return [
              row,
              <div
                key={`day-${m.id}`}
                className="my-2 self-center rounded-full bg-[var(--tk-fill)] px-3 py-1 text-xs font-semibold text-[var(--ton-text-2)]"
              >
                {dayLabel(m.at)}
              </div>,
            ]
          })
        )}
        {query.hasNextPage && (
          <TonButton
            size="s"
            className="shrink-0 self-center"
            loading={query.isFetchingNextPage}
            onClick={() => query.fetchNextPage()}
          >
            Older messages
          </TonButton>
        )}
      </div>

      {selected ? (
        <div className="flex items-center gap-2 px-4 py-3 shadow-[inset_0_0.5px_0_0_var(--tk-separator)]">
          <span className="flex-1 text-sm font-semibold">
            {selected.size} selected
          </span>
          <TonButton size="s" onClick={() => setSelected(null)}>
            Cancel
          </TonButton>
          <TonButton
            size="s"
            tone="danger"
            disabled={selected.size === 0}
            onClick={() => setConfirm("messages")}
          >
            Delete
          </TonButton>
        </div>
      ) : (
        <Composer
          botId={botId}
          peerId={peerId}
          draft={draft}
          onDraft={onDraft}
          onSent={refresh}
        />
      )}

      <TonDialog
        open={confirm !== null}
        onOpenChange={(open) => !open && setConfirm(null)}
        icon={Delete02Icon}
        tone="red"
        title={
          confirm === "conversation"
            ? "Delete this conversation?"
            : `Delete ${selected?.size ?? 0} message${selected?.size === 1 ? "" : "s"}?`
        }
        description="Removed from the panel and the bot's database for good. Nothing is deleted in Telegram."
        footer={
          <div className="grid w-full grid-cols-2 gap-2.5">
            <TonButton onClick={() => setConfirm(null)}>Cancel</TonButton>
            <TonButton
              tone="danger"
              loading={remove.isPending}
              onClick={() => remove.mutate()}
            >
              Delete
            </TonButton>
          </div>
        }
      />
    </section>
  )
}

function PeerTitle({ id, peer }: { id: string; peer?: Conversation }) {
  return (
    <div className="min-w-0 flex-1">
      <UserHoverCard id={id}>
        <button
          type="button"
          dir="auto"
          className="block max-w-full truncate text-left text-[15px] font-semibold"
        >
          {peer?.name || id}
        </button>
      </UserHoverCard>
      <div className="truncate text-xs text-[var(--ton-text-2)]">
        {peer?.username ? `@${peer.username.replace(/^@/, "")} · ` : ""}
        <span className="font-mono">{id}</span>
      </div>
    </div>
  )
}

const AUTHOR: Record<ChatFrom, string> = {
  user: "User",
  bot: "Bot",
  operator: "You",
}

function Bubble({
  botId,
  message: m,
  selected,
  selecting,
  onToggle,
  onReply,
}: {
  botId: string
  message: ChatMessage
  selected?: boolean
  selecting: boolean
  onToggle: () => void
  onReply: () => void
}) {
  const mine = m.from !== "user"
  const pending = m.status === "pending"
  return (
    <div
      className={`group flex items-end gap-2 ${mine ? "flex-row-reverse" : ""}`}
    >
      {selecting && (
        <input
          type="checkbox"
          className="ton-checkbox mb-2 shrink-0"
          aria-label={`Select: ${previewText(m)}`}
          checked={!!selected}
          onChange={onToggle}
        />
      )}
      <div
        className="flex max-w-[min(80%,30rem)] min-w-0 flex-col gap-1 rounded-2xl px-3 py-2"
        style={{
          background:
            m.from === "operator"
              ? "var(--tk-accent-bg)"
              : mine
                ? "var(--tk-fill)"
                : "var(--tk-field)",
        }}
      >
        {m.from === "bot" && (
          <span className="text-xs font-semibold text-[var(--ton-text-2)]">
            Bot
          </span>
        )}
        {m.reply_to && (
          <div className="border-l-2 border-[var(--tk-accent)] pl-2 text-xs text-[var(--ton-text-2)]">
            <div className="font-semibold">
              {m.reply_to.from === "operator"
                ? "Operator"
                : AUTHOR[m.reply_to.from]}
            </div>
            <div dir="auto" className="line-clamp-2 break-words">
              {previewText(m.reply_to)}
            </div>
          </div>
        )}
        <ChatMedia botId={botId} message={m} />
        {/* No attachment to show it by: say what this was. */}
        {!m.file && m.kind !== "text" && (
          <span className="text-xs font-semibold text-[var(--ton-text-2)]">
            {kindLabel(m.kind)}
          </span>
        )}
        {m.text && (
          <p
            dir="auto"
            className="text-sm [overflow-wrap:anywhere] break-words whitespace-pre-wrap"
          >
            {m.text}
          </p>
        )}
        <span className="flex items-center gap-1 self-end text-[11px] text-[var(--ton-text-2)]">
          {m.edited && "edited"}
          {clock(m.at)}
          {pending && (
            <HugeiconsIcon
              icon={Clock01Icon}
              className="size-3"
              aria-label="Sending"
            />
          )}
        </span>
        {m.status === "failed" && (
          <span className="text-xs text-[var(--tk-red)]">
            Not delivered{m.error ? `: ${m.error}` : ""}
          </span>
        )}
      </div>
      {!selecting && (
        <span className="flex shrink-0 gap-1 self-center transition-opacity group-hover:opacity-100 focus-within:opacity-100 [@media(hover:hover)]:opacity-0">
          {!m.status && (
            <button
              type="button"
              className="ton-iconbtn"
              aria-label="Reply"
              title="Reply"
              onClick={onReply}
            >
              <HugeiconsIcon icon={ArrowTurnBackwardIcon} />
            </button>
          )}
          <button
            type="button"
            className="ton-iconbtn"
            aria-label="Select to delete"
            title="Select to delete"
            onClick={onToggle}
          >
            <HugeiconsIcon icon={Delete02Icon} />
          </button>
        </span>
      )}
    </div>
  )
}

function Composer({
  botId,
  peerId,
  draft,
  onDraft,
  onSent,
}: {
  botId: string
  peerId: string
  draft: Draft
  onDraft: (d: Draft) => void
  onSent: () => void
}) {
  const box = useRef<HTMLTextAreaElement>(null)
  const idem = useIdempotencyKey()
  const { text, replyTo } = draft
  const send = useMutation({
    mutationFn: (body: { text: string; reply_to?: string }) =>
      chat.send(botId, peerId, body, idem.keyFor(body)),
    onSuccess: () => {
      idem.reset()
      onDraft({ text: "", replyTo: null })
      onSent()
      box.current?.focus()
    },
    onError: (e) =>
      toast.add({
        title: "Message not sent",
        description: errorText(e),
        type: "error",
      }),
  })
  const tooLong = text.length > MAX_TEXT
  const submit = () => {
    if (!text.trim() || tooLong || send.isPending) return
    send.mutate({
      text: text.trim(),
      ...(replyTo ? { reply_to: replyTo.id } : {}),
    })
  }
  useEffect(() => {
    if (replyTo) box.current?.focus()
  }, [replyTo])

  return (
    <form
      className="flex flex-col gap-2 px-4 py-3 shadow-[inset_0_0.5px_0_0_var(--tk-separator)]"
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      {replyTo && (
        <div className="flex items-center gap-2 border-l-2 border-[var(--tk-accent)] pl-2 text-xs">
          <span dir="auto" className="min-w-0 flex-1 truncate">
            <span className="font-semibold">Reply to: </span>
            {previewText(replyTo)}
          </span>
          <button
            type="button"
            className="ton-iconbtn"
            aria-label="Cancel reply"
            onClick={() => onDraft({ ...draft, replyTo: null })}
          >
            <HugeiconsIcon icon={Cancel01Icon} />
          </button>
        </div>
      )}
      <div className="flex items-end gap-2">
        <textarea
          ref={box}
          dir="auto"
          rows={1}
          value={text}
          readOnly={send.isPending}
          placeholder="Message"
          aria-label="Message"
          aria-invalid={tooLong || undefined}
          className="field-sizing-content max-h-40 min-h-11 min-w-0 flex-1 resize-none rounded-[22px] bg-[var(--tk-field)] px-4 py-2.5 text-base outline-none focus-visible:ring-2 focus-visible:ring-[var(--tk-accent)] md:text-sm"
          onChange={(e) => onDraft({ ...draft, text: e.target.value })}
          onKeyDown={(e) => {
            // Enter also confirms an input method's suggestion: not a send.
            if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing)
              return
            e.preventDefault()
            submit()
          }}
        />
        <TonButton
          type="submit"
          tone="primary"
          icon={SentIcon}
          loading={send.isPending}
          disabled={!text.trim() || tooLong}
        >
          Send
        </TonButton>
      </div>
      {tooLong && (
        <p className="text-xs text-[var(--tk-red)]">
          {text.length} of {MAX_TEXT} characters. Shorten it to send.
        </p>
      )}
    </form>
  )
}
