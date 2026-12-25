import type { ReactElement } from "react"
import { useQuery } from "@tanstack/react-query"

import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from "@workspace/ui/components/hover-card"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { toast } from "@workspace/ui/components/toast"

import { ApiError, bots } from "@/lib/api"
import { useBotSchema } from "@/lib/botSchema"
import { getDottedValue } from "@/lib/renderers"
import { isInlineImage } from "@/lib/rowOptions"
import type { SchemaUserProfile } from "@/lib/schema"
import { CellRenderer } from "@/components/renderers/CellRenderer"

/** Shows who a Telegram id is on hover or keyboard focus. Where the schema
 * declares no user_profile, the trigger is returned as it is. */
export function UserHoverCard({
  id,
  children,
}: {
  id: string
  children: ReactElement
}) {
  const bot = useBotSchema()
  const profile = bot?.schema.user_profile
  if (!bot || !profile) return children
  return (
    <HoverCard>
      <HoverCardTrigger delay={350} closeDelay={150} render={children} />
      {/* Portaled, but React still bubbles clicks to the table row. */}
      <HoverCardContent onClick={(e) => e.stopPropagation()}>
        {/* Mounted only while open, so nothing is fetched until a hover. */}
        <ProfileCard botId={bot.botId} profile={profile} id={id} />
      </HoverCardContent>
    </HoverCard>
  )
}

/** "user 123" inside a line of text. */
export function UserMention({ id }: { id: string | number }) {
  const text = String(id)
  return (
    <UserHoverCard id={text}>
      <button
        type="button"
        className="underline decoration-dotted underline-offset-2"
        title="Click to copy"
        onClick={(e) => {
          e.stopPropagation()
          void navigator.clipboard?.writeText(text)
          toast.add({ title: "Copied user ID", description: text })
        }}
      >
        user {text}
      </button>
    </UserHoverCard>
  )
}

function ProfileCard({
  botId,
  profile,
  id,
}: {
  botId: string
  profile: SchemaUserProfile
  id: string
}) {
  const q = useQuery({
    queryKey: ["resource-detail", botId, profile.resource_id, id],
    queryFn: () => bots.getResourceDetail(botId, profile.resource_id, id),
    staleTime: 60_000,
    retry: false,
  })
  const at = (path: string | undefined) =>
    path ? getDottedValue(q.data, path) : undefined

  if (q.isLoading)
    return (
      <div className="flex items-center gap-3" aria-label="Loading profile">
        <Skeleton className="size-12 rounded-full" />
        <div className="flex flex-1 flex-col gap-2">
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-3 w-20" />
        </div>
      </div>
    )
  if (q.isError || !q.data)
    return (
      <p className="text-sm text-muted-foreground">
        {q.error instanceof ApiError && q.error.status === 404
          ? "This id is not in the bot's user list."
          : "Could not load this profile."}
      </p>
    )

  const text = (v: unknown) => (v == null || v === "" ? "" : String(v))
  const username = text(at(profile.username)).replace(/^@/, "")
  const name = text(at(profile.name)) || username || id
  const photo = at(profile.photo)
  const bio = text(at(profile.bio))
  const fields = (profile.fields ?? []).filter((f) => text(at(f.path)) !== "")
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        {isInlineImage(photo) ? (
          <img
            src={photo}
            alt=""
            className="size-12 shrink-0 rounded-full object-cover"
          />
        ) : (
          <span
            aria-hidden
            className="flex size-12 shrink-0 items-center justify-center rounded-full bg-muted text-lg font-semibold"
          >
            {[...name][0]?.toUpperCase()}
          </span>
        )}
        <div className="min-w-0">
          <div dir="auto" className="truncate text-[15px] font-semibold">
            {name}
          </div>
          <div className="truncate text-xs text-muted-foreground">
            {/^\w{4,32}$/.test(username) && (
              <>
                <a
                  href={`https://t.me/${username}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary hover:underline"
                >
                  @{username}
                </a>
                {" · "}
              </>
            )}
            <span className="font-mono">{id}</span>
          </div>
        </div>
      </div>
      {bio && (
        <p dir="auto" className="text-sm break-words whitespace-pre-line">
          {bio}
        </p>
      )}
      {fields.length > 0 && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
          {fields.map((f) => (
            <div key={f.path} className="contents">
              <dt className="text-muted-foreground">{f.title}</dt>
              <dd className="flex min-w-0 justify-end text-right font-medium">
                <CellRenderer render={f.render} value={at(f.path)} />
              </dd>
            </div>
          ))}
        </dl>
      )}
      <OpenChatButton id={id} />
    </div>
  )
}

/** Opens the chat with this user, where there is one to open. */
export function OpenChatButton({ id }: { id: string }) {
  const openChat = useBotSchema()?.openChat
  if (!openChat) return null
  return (
    <button
      type="button"
      className="ton-pill self-start"
      onClick={() => openChat(id)}
    >
      Open chat
    </button>
  )
}
