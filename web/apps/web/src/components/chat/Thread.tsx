import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react"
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
  Copy01Icon,
  Delete02Icon,
  MoreHorizontalIcon,
  RefreshIcon,
  Tick02Icon,
} from "@hugeicons/core-free-icons"
import { toast } from "sonner"

import { Avatar, AvatarFallback } from "@workspace/ui/components/avatar"
import { Button } from "@workspace/ui/components/button"
import {
  ChatBubble,
  ChatMessage as ChatMessageRow,
  ChatName,
  ChatQuote,
  ChatText,
} from "@workspace/ui/components/chat-bubble"
import { ChatInput, ChatInputReply } from "@workspace/ui/components/chat-input"
import { Checkbox } from "@workspace/ui/components/checkbox"
import {
  Conversation as ConversationMessages,
  ConversationHeader,
  ConversationNote,
  ConversationTitle,
} from "@workspace/ui/components/conversation"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu"
import { MediaViewer } from "@workspace/ui/components/media-viewer"
import {
  MessageMenu,
  MessageMenuContent,
  MessageMenuItem,
  MessageMenuTrigger,
} from "@workspace/ui/components/message-menu"
import { Reveal } from "@workspace/ui/components/reveal"
import { Spinner } from "@workspace/ui/components/spinner"

import { chat } from "@/lib/api"
import {
  flatten,
  kindLabel,
  previewText,
  type ChatFrom,
  type ChatMessage,
} from "@/lib/chat"
import { viewerItem } from "@/lib/chatMedia"
import { useIdempotencyKey } from "@/lib/idempotency"
import { initial, plural } from "@/lib/text"
import { clock, dayLabel } from "@/lib/time"
import { errorText } from "@/lib/error"
import { ConfirmDialog, ErrorNotice } from "@/components/page"
import { UserHoverCard } from "@/components/UserHoverCard"
import { ChatMedia } from "./ChatMedia"

const PAGE = "50"
const MAX_TEXT = 4096
const POLL = 5_000
/** The most messages the panel deletes in one request. */
const MAX_DELETE = 200

export interface Draft {
  text: string
  replyTo: ChatMessage | null
}

/** Takes the draft as it is by then: a send ends long after it was started. */
export type ChangeDraft = (change: (d: Draft) => Partial<Draft>) => void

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
  onDraft: ChangeDraft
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
  // What is about to be deleted: the ids of messages, or all of it.
  const [confirm, setConfirm] = useState<string[] | "conversation" | null>(null)
  // What it said stays readable while the window closes.
  const [asked, setAsked] = useState(confirm)
  if (confirm && confirm !== asked) setAsked(confirm)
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
        : chat.deleteMessages(botId, peerId, confirm ?? []),
    onSuccess: () => {
      const all = confirm === "conversation"
      setConfirm(null)
      setSelected(null)
      void refresh()
      if (all) onClose()
    },
    onError: (e) =>
      toast.error("Could not delete", { description: errorText(e) }),
  })

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else if (next.size < MAX_DELETE) next.add(id)
      return next
    })

  // Older messages come in above what is being read, which stays in place.
  const scroller = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const heightBefore = useRef<number | null>(null)
  const pages = query.data?.pages.length
  useLayoutEffect(() => {
    const list = scroller.current
    if (!list || heightBefore.current === null) return
    list.scrollTop += list.scrollHeight - heightBefore.current
    heightBefore.current = null
  }, [pages])

  const goTo = (id: string) => {
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches
    scroller.current
      ?.querySelector(`[data-message="${CSS.escape(id)}"]`)
      ?.scrollIntoView({
        block: "center",
        behavior: calm ? "instant" : "smooth",
      })
  }

  const name = peer.data?.name || peerId

  // Kept by id: older messages and new ones move the places.
  const [viewed, setViewed] = useState("")
  const [isViewing, setViewing] = useState(false)
  const media = messages
    .toReversed()
    .flatMap(
      (m) =>
        viewerItem(
          botId,
          m,
          author(m.from, name),
          `${dayLabel(m.at)}, ${clock(m.at)}`
        ) ?? []
    )
  const username = peer.data?.username?.replace(/^@/, "")

  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col">
      <ConversationHeader>
        <Button
          size="icon-sm"
          variant="ghost"
          className="md:hidden"
          aria-label="Back to conversations"
          onClick={onClose}
        >
          <HugeiconsIcon
            icon={ArrowLeft01Icon}
            strokeWidth={2}
            className="rtl:-scale-x-100"
          />
        </Button>
        <Avatar>
          <AvatarFallback aria-hidden>{initial(name)}</AvatarFallback>
        </Avatar>
        <ConversationTitle
          detail={
            <span className="truncate">
              {username && `@${username} · `}
              {peerId}
            </span>
          }
        >
          <UserHoverCard id={peerId}>
            <button type="button" className="max-w-full truncate">
              {name}
            </button>
          </UserHoverCard>
        </ConversationTitle>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="icon-sm" variant="ghost" aria-label="More">
              <HugeiconsIcon icon={MoreHorizontalIcon} strokeWidth={2} />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => void refresh()}>
              <HugeiconsIcon icon={RefreshIcon} strokeWidth={2} />
              Refresh
            </DropdownMenuItem>
            <DropdownMenuItem
              variant="destructive"
              disabled={messages.length === 0}
              onSelect={() => setConfirm("conversation")}
            >
              <HugeiconsIcon icon={Delete02Icon} strokeWidth={2} />
              Delete conversation
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </ConversationHeader>

      {messages.length === 0 ? (
        <div className="grid min-h-0 flex-1 place-items-center p-4 text-[15px]/5 font-medium text-muted-foreground">
          {query.isLoading ? (
            <Spinner className="size-6" />
          ) : query.isError ? (
            <ErrorNotice
              title="Could not load messages"
              error={query.error}
              onRetry={() => query.refetch()}
            />
          ) : (
            "No messages yet."
          )}
        </div>
      ) : (
        <ConversationMessages
          ref={scroller}
          aria-label={`Messages with ${name}`}
          jumpKey={messages.find((m) => m.from === "operator")?.id}
          contentClassName="mx-auto w-full max-w-180"
        >
          {query.hasNextPage && (
            <Button
              size="sm"
              variant="secondary"
              className="my-2 self-center"
              loading={query.isFetchingNextPage}
              onClick={() => {
                heightBefore.current = scroller.current?.scrollHeight ?? null
                void query.fetchNextPage()
              }}
            >
              Older messages
            </Button>
          )}
          {messages.toReversed().map((m, i, all) => {
            const before = all[i - 1]
            const isNewDay = !before || dayLabel(before.at) !== dayLabel(m.at)
            const bubble = (
              <Bubble
                botId={botId}
                message={m}
                name={name}
                joined={before?.from === m.from && !isNewDay}
                onGoTo={goTo}
                onOpen={() => {
                  setViewed(m.id)
                  setViewing(true)
                }}
                onReply={() => onDraft(() => ({ replyTo: m }))}
                onWrite={() => field.current?.focus()}
                onSelect={() => toggle(m.id)}
                onDelete={() => setConfirm([m.id])}
              />
            )
            return (
              // Relative, or the hidden names in it make the page taller.
              <div key={m.id} data-message={m.id} className="flex flex-col">
                {isNewDay && (
                  <ConversationNote>{dayLabel(m.at)}</ConversationNote>
                )}
                {selected ? (
                  <div className="flex items-center gap-3">
                    <Checkbox
                      aria-label={`Select: ${previewText(m)}`}
                      checked={selected.has(m.id)}
                      onCheckedChange={() => toggle(m.id)}
                    />
                    <div className="flex min-w-0 flex-1 flex-col">{bubble}</div>
                  </div>
                ) : (
                  bubble
                )}
              </div>
            )
          })}
        </ConversationMessages>
      )}

      <div className="mx-auto w-full max-w-180 px-3 pb-3">
        {selected ? (
          <div className="flex min-h-12 items-center gap-2 ps-4">
            <span className="flex-1 text-[15px]/5 font-bold tabular-nums">
              {selected.size} selected
            </span>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setSelected(null)}
            >
              Cancel
            </Button>
            <Button
              size="sm"
              variant="destructive"
              disabled={selected.size === 0}
              onClick={() => setConfirm([...selected])}
            >
              Delete
            </Button>
          </div>
        ) : (
          <Composer
            field={field}
            botId={botId}
            peerId={peerId}
            name={name}
            draft={draft}
            onDraft={onDraft}
            onSent={refresh}
          />
        )}
      </div>

      <MediaViewer
        items={media}
        open={isViewing && media.length > 0}
        onOpenChange={setViewing}
        index={media.findIndex((item) => item.id === viewed)}
        onIndexChange={(index) => setViewed(media[index]?.id ?? "")}
      />
      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={
          asked === "conversation"
            ? "Delete this conversation?"
            : `Delete ${plural(asked?.length ?? 0, "message")}?`
        }
        description="Removed from the panel and the bot's database for good. Nothing is deleted in Telegram."
        confirmLabel="Delete"
        pending={remove.isPending}
        onConfirm={() => remove.mutate()}
      />
    </section>
  )
}

const author = (from: ChatFrom, name: string) =>
  from === "user" ? name : from === "bot" ? "Bot" : "Operator"

function Bubble({
  botId,
  message: m,
  name,
  joined,
  onGoTo,
  onOpen,
  onReply,
  onWrite,
  onSelect,
  onDelete,
}: {
  botId: string
  message: ChatMessage
  name: string
  joined: boolean
  onGoTo: (id: string) => void
  /** Its picture or video, in the viewer. */
  onOpen: () => void
  onReply: () => void
  /** The menu is gone, and the field may take the focus. */
  onWrite: () => void
  onSelect: () => void
  onDelete: () => void
}) {
  const mine = m.from !== "user"
  const { text, reply_to: answered } = m
  const isWriting = useRef(false)
  // A round video message is its own shape, unless something goes with it.
  const isBare = m.kind === "video_note" && !!m.file?.id && !text && !answered
  const Body = isBare ? "div" : ChatBubble
  const when = {
    time: clock(m.at),
    status: !mine
      ? undefined
      : m.status === "pending"
        ? ("sending" as const)
        : (m.status ?? ("sent" as const)),
    note: m.edited ? "Edited" : undefined,
  }
  return (
    <ChatMessageRow
      from={mine ? "me" : "them"}
      joined={joined}
      label={author(m.from, name)}
    >
      <MessageMenu>
        <MessageMenuTrigger asChild>
          <Body>
            {/* What the bot said by itself, apart from what people wrote. */}
            {m.from === "bot" && !joined && !isBare && <ChatName>Bot</ChatName>}
            {answered && (
              <ChatQuote
                name={author(answered.from, name)}
                onClick={() => onGoTo(answered.id)}
              >
                {previewText(answered)}
              </ChatQuote>
            )}
            <ChatMedia
              botId={botId}
              message={m}
              when={text ? {} : when}
              onOpen={onOpen}
            />
            {text ? (
              <ChatText {...when}>{text}</ChatText>
            ) : (
              // No attachment to show it by: say what this was.
              !m.file && <ChatText {...when}>{kindLabel(m.kind)}</ChatText>
            )}
          </Body>
        </MessageMenuTrigger>
        <MessageMenuContent
          onCloseAutoFocus={(event) => {
            // To the field, and else back to the message.
            if (!isWriting.current) return
            isWriting.current = false
            event.preventDefault()
            onWrite()
          }}
        >
          {!m.status && (
            <MessageMenuItem
              onSelect={() => {
                isWriting.current = true
                onReply()
              }}
            >
              <HugeiconsIcon icon={ArrowTurnBackwardIcon} strokeWidth={2} />
              Reply
            </MessageMenuItem>
          )}
          {text && (
            <MessageMenuItem
              onSelect={() => void navigator.clipboard?.writeText(text)}
            >
              <HugeiconsIcon icon={Copy01Icon} strokeWidth={2} />
              Copy
            </MessageMenuItem>
          )}
          <MessageMenuItem onSelect={onSelect}>
            <HugeiconsIcon icon={Tick02Icon} strokeWidth={2} />
            Select
          </MessageMenuItem>
          <MessageMenuItem variant="destructive" onSelect={onDelete}>
            <HugeiconsIcon icon={Delete02Icon} strokeWidth={2} />
            Delete
          </MessageMenuItem>
        </MessageMenuContent>
      </MessageMenu>
      {m.status === "failed" && (
        <p className="px-3 pt-1 text-end text-[13px]/[18px] font-semibold text-danger">
          Not delivered{m.error ? `: ${m.error}` : ""}
        </p>
      )}
    </ChatMessageRow>
  )
}

function Composer({
  field,
  botId,
  peerId,
  name,
  draft: { text, replyTo },
  onDraft,
  onSent,
}: {
  field: RefObject<HTMLTextAreaElement | null>
  botId: string
  peerId: string
  name: string
  draft: Draft
  onDraft: ChangeDraft
  onSent: () => void
}) {
  const idem = useIdempotencyKey()
  const send = useMutation({
    mutationFn: (sent: Draft) => {
      const body = {
        text: sent.text,
        ...(sent.replyTo ? { reply_to: sent.replyTo.id } : {}),
      }
      return chat.send(botId, peerId, body, idem.keyFor(body))
    },
    onSuccess: () => {
      idem.reset()
      onSent()
    },
    onError: (e, sent) => {
      // Back into the field, unless something new is there by now.
      onDraft((d) => (d.text ? {} : sent))
      toast.error("Message not sent", { description: errorText(e) })
    },
  })
  const tooLong = text.length > MAX_TEXT
  // ChatInput empties itself after onSend. A text that was not taken stays.
  const refused = useRef(false)

  return (
    <div
      onKeyDown={(e) => {
        if (e.key === "Escape" && replyTo) onDraft(() => ({ replyTo: null }))
      }}
    >
      <Reveal open={tooLong}>
        <p
          role="alert"
          className="px-3 pb-2 text-[13px]/[18px] font-bold text-danger"
        >
          {text.length} of {MAX_TEXT} characters. Shorten it to send.
        </p>
      </Reveal>
      <ChatInput
        ref={field}
        value={text}
        onValueChange={(next) => {
          if (refused.current) refused.current = false
          else onDraft(() => ({ text: next }))
        }}
        onSend={(message) => {
          if (!message || tooLong || send.isPending) {
            refused.current = true
            return
          }
          send.mutate({ text: message, replyTo })
          onDraft(() => ({ replyTo: null }))
        }}
      >
        <ChatInputReply
          open={replyTo !== null}
          title={replyTo ? author(replyTo.from, name) : undefined}
          text={replyTo ? previewText(replyTo) : undefined}
          onClose={() => onDraft(() => ({ replyTo: null }))}
        />
      </ChatInput>
    </div>
  )
}
