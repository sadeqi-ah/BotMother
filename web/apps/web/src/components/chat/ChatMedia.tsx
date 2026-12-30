import {
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type SyntheticEvent,
} from "react"

import {
  ChatFile,
  ChatPhoto,
  ChatTime,
} from "@workspace/ui/components/chat-bubble"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { VoiceMessage } from "@workspace/ui/components/voice-message"

import { chat } from "@/lib/api"
import {
  kindLabel,
  mediaView,
  playTime,
  type ChatFile as File,
  type ChatMessage,
} from "@/lib/chat"
import { formatBytes } from "@/lib/renderers"
import { FormDialog } from "@/components/page"
import { ChatVideo } from "./ChatVideo"

/** When it was sent, unless a text under it says so. */
type When = Pick<ComponentProps<typeof ChatTime>, "time" | "status" | "note">

/** The attachment of a message. Images load as they scroll into view; video
 * and sound load when played, since each comes whole through the bot. */
export function ChatMedia({
  botId,
  message,
  when,
}: {
  botId: string
  message: ChatMessage
  when: When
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
  const fail = () => setFailed(true)

  if (view === "image")
    return (
      <Photo
        url={url}
        alt={kindLabel(kind)}
        time={time}
        status={status}
        onFail={fail}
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
      <>
        <ChatVideo
          load={() => fetchFile(url)}
          kind={kind}
          label={details(name, file)}
          onError={fail}
        />
        <ChatTime {...when} className="self-end" />
      </>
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
  return [
    first,
    file.duration ? playTime(file.duration) : "",
    file.size ? formatBytes(file.size) : "",
  ]
    .filter(Boolean)
    .join(" · ")
}

async function fetchFile(url: string) {
  const res = await fetch(url, { credentials: "same-origin" })
  if (!res.ok) throw new Error(res.statusText)
  return res.blob()
}

function Photo({
  url,
  alt,
  time,
  status,
  onFail,
}: {
  url: string
  alt: string
  onFail: () => void
} & Pick<When, "time" | "status">) {
  const place = useRef<HTMLDivElement>(null)
  const [isNear, setNear] = useState(false)
  // The bot does not say how large a picture is; the picture itself does.
  const [size, setSize] = useState({ width: 4, height: 3 })
  const [open, setOpen] = useState(false)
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
    <>
      <ChatPhoto
        src={url}
        alt={alt}
        {...size}
        time={time}
        status={status}
        aria-label={`Open ${alt}`}
        onClick={() => setOpen(true)}
        // They come from the picture inside.
        onLoadCapture={(e: SyntheticEvent) => {
          const { naturalWidth, naturalHeight } = e.target as HTMLImageElement
          if (naturalWidth && naturalHeight)
            setSize({ width: naturalWidth, height: naturalHeight })
        }}
        onErrorCapture={onFail}
      />
      {/* Until CaratUI has a viewer for pictures and videos. */}
      <FormDialog
        open={open}
        onOpenChange={setOpen}
        title={alt}
        className="sm:max-w-3xl"
      >
        <img
          src={url}
          alt={alt}
          className="mx-auto max-h-[75svh] max-w-full rounded-2xl object-contain"
        />
      </FormDialog>
    </>
  )
}

const BARS = 32
const FLAT = Array.from({ length: BARS }, () => 0.35)
/** Reading how loud a sound is unpacks all of it, so only for short ones. */
const MAX_DECODE = 3_000_000

function Voice({
  url,
  file,
  time,
  status,
}: { url: string; file: File } & Pick<When, "time" | "status">) {
  const [sound, setSound] = useState<{ peaks: number[]; duration?: number }>({
    peaks: FLAT,
  })
  const src = useRef("")
  useEffect(() => () => URL.revokeObjectURL(src.current), [])
  const duration = file.duration || sound.duration

  return (
    <VoiceMessage
      src={async () => {
        const blob = await fetchFile(url)
        if (blob.size <= MAX_DECODE)
          measure(blob).then(setSound, () => {
            // Some browsers play a format they can't unpack. The bars stay flat.
          })
        return (src.current = URL.createObjectURL(blob))
      }}
      duration={duration || 1}
      peaks={sound.peaks}
      formatTime={duration ? playTime : () => ""}
      time={time}
      status={status}
    />
  )
}

/** The length of a sound, and how loud it is along the way, from 0 to 1. */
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
  return { peaks: loud.map((l) => l / top), duration: audio.duration }
}
