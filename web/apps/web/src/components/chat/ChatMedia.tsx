import { useEffect, useRef, useState, type ComponentProps } from "react"

import {
  ChatFile,
  ChatPhoto,
  ChatTime,
} from "@workspace/ui/components/chat-bubble"
import { ChatVideo } from "@workspace/ui/components/chat-video"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { VoiceMessage } from "@workspace/ui/components/voice-message"

import { chat } from "@/lib/api"
import {
  kindLabel,
  mediaView,
  type ChatFile as File,
  type ChatMessage,
} from "@/lib/chat"
import { fetchFile } from "@/lib/chatMedia"
import { formatBytes } from "@/lib/renderers"

/** When it was sent, unless a text under it says so. */
type When = Pick<ComponentProps<typeof ChatTime>, "time" | "status" | "note">

/** The attachment of a message. Images load as they scroll into view; video
 * and sound load when played, since each comes whole through the bot. */
export function ChatMedia({
  botId,
  message,
  when,
  onOpen,
}: {
  botId: string
  message: ChatMessage
  when: When
  /** Shows the picture or the video in the viewer. */
  onOpen: () => void
}) {
  const { file, kind } = message
  const [failed, setFailed] = useState(false)
  if (!file) return null
  const name = file.name || kindLabel(kind)
  const { time, status } = when
  if (!file.id)
    return (
      <ChatFile
        name={name}
        detail={details("Open it in Telegram", file)}
        time={time}
        status={status}
      />
    )
  const url = chat.fileUrl(botId, file.id)
  const view = failed ? "file" : mediaView(kind, file.mime)
  if (view === "image")
    return (
      <Photo
        url={url}
        alt={kindLabel(kind)}
        time={time}
        status={status}
        onOpen={onOpen}
        onFail={() => setFailed(true)}
      />
    )
  if (view === "audio")
    return (
      <>
        {kind === "audio" && (
          <span dir="auto" className="truncate font-bold">
            {name}
          </span>
        )}
        <Voice url={url} file={file} time={time} status={status} />
      </>
    )
  if (view === "video")
    return (
      <ChatVideo
        // Fetched whole and played from memory: seeking then works in every
        // browser, though the bot answers no range requests.
        src={() => fetchFile(url)}
        alt={kindLabel(kind)}
        variant={
          kind === "video_note"
            ? "round"
            : kind === "animation" || kind === "sticker"
              ? "loop"
              : "video"
        }
        duration={file.duration ?? undefined}
        size={file.size ? formatBytes(file.size) : undefined}
        time={time}
        status={status}
        onOpen={kind === "video_note" ? undefined : onOpen}
      />
    )
  return (
    <ChatFile
      href={url}
      name={name}
      detail={details(
        failed ? "Could not show it. Download" : "Download",
        file
      )}
      time={time}
      status={status}
    />
  )
}

function details(first: string, file: File) {
  return [first, file.size ? formatBytes(file.size) : ""]
    .filter(Boolean)
    .join(" · ")
}

function Photo({
  url,
  alt,
  time,
  status,
  onOpen,
  onFail,
}: {
  url: string
  alt: string
  onOpen: () => void
  onFail: () => void
} & Pick<When, "time" | "status">) {
  const place = useRef<HTMLDivElement>(null)
  const [isNear, setNear] = useState(false)
  useEffect(() => {
    if (!place.current) return
    const observer = new IntersectionObserver(
      ([entry]) => entry?.isIntersecting && setNear(true),
      { rootMargin: "400px" }
    )
    observer.observe(place.current)
    return () => observer.disconnect()
  }, [])

  if (!isNear) return <Skeleton ref={place} className="h-45 w-55 rounded-2xl" />
  return (
    <ChatPhoto
      src={url}
      alt={alt}
      time={time}
      status={status}
      aria-label={`Open ${alt}`}
      onClick={onOpen}
      // It comes from the picture inside.
      onErrorCapture={onFail}
    />
  )
}

const BARS = 32
/** Reading how loud a sound is unpacks all of it, so only for short ones. */
const MAX_DECODE = 3_000_000

function Voice({
  url,
  file,
  time,
  status,
}: { url: string; file: File } & Pick<When, "time" | "status">) {
  const [peaks, setPeaks] = useState<number[]>()
  return (
    <VoiceMessage
      src={async () => {
        const blob = await fetchFile(url)
        if (blob.size <= MAX_DECODE)
          measure(blob).then(setPeaks, () => {
            // Some browsers play a format they can't unpack. The bars stay flat.
          })
        return blob
      }}
      duration={file.duration ?? undefined}
      peaks={peaks}
      time={time}
      status={status}
    />
  )
}

/** How loud a sound is along the way, from 0 to 1. */
async function measure(blob: Blob) {
  const context = new OfflineAudioContext(1, 1, 44_100)
  const audio = await context.decodeAudioData(await blob.arrayBuffer())
  const samples = audio.getChannelData(0)
  const step = Math.max(1, Math.floor(samples.length / BARS))
  const loud = Array.from({ length: BARS }, (_, bar) => {
    let sum = 0
    for (let i = bar * step; i < (bar + 1) * step; i += 16)
      sum += Math.abs(samples[i] ?? 0)
    return sum
  })
  const top = Math.max(...loud) || 1
  return loud.map((l) => l / top)
}
