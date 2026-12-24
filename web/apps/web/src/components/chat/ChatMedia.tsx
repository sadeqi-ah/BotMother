import { useEffect, useState } from "react"
import { HugeiconsIcon } from "@hugeicons/react"
import {
  Download01Icon,
  File01Icon,
  PlayIcon,
} from "@hugeicons/core-free-icons"

import { chat } from "@/lib/api"
import {
  kindLabel,
  mediaView,
  playTime,
  type ChatFile,
  type ChatMessage,
} from "@/lib/chat"
import { formatBytes } from "@/lib/renderers"
import { TonSpinner } from "@/components/ton/ui"

/** The attachment of a message. Images load as they scroll into view; video
 * and sound load when played, since each comes whole through the bot. */
export function ChatMedia({
  botId,
  message,
}: {
  botId: string
  message: ChatMessage
}) {
  const { file, kind } = message
  const [failed, setFailed] = useState(false)
  if (!file) return null
  if (!file.id)
    return (
      <Row
        title={file.name || kindLabel(kind)}
        caption={`${details(file)}Too large to load here. Open it in Telegram.`}
      />
    )
  const url = chat.fileUrl(botId, file.id)
  const view = failed ? "file" : mediaView(kind, file.mime)
  const fail = () => setFailed(true)
  if (view === "image")
    return (
      <Picture url={url} alt={kindLabel(kind)} kind={kind} onError={fail} />
    )
  if (view === "video" || view === "audio")
    return (
      <Player url={url} view={view} kind={kind} file={file} onError={fail} />
    )
  return (
    <a
      href={url}
      download={file.name || kind}
      className="block rounded-2xl hover:bg-[var(--tk-fill)]"
    >
      <Row
        title={file.name || kindLabel(kind)}
        caption={`${details(file)}${failed ? "Could not show it. Download" : "Download"}`}
        download
      />
    </a>
  )
}

function details(file: ChatFile) {
  const parts = [
    file.duration ? playTime(file.duration) : "",
    file.size ? formatBytes(file.size) : "",
  ].filter(Boolean)
  return parts.length ? `${parts.join(" · ")} · ` : ""
}

function Row({
  title,
  caption,
  download,
}: {
  title: string
  caption: string
  download?: boolean
}) {
  return (
    <span className="flex items-center gap-3 p-1">
      <span className="ton-activity__icon" data-tone="blue">
        <HugeiconsIcon
          icon={download ? Download01Icon : File01Icon}
          className="size-5"
        />
      </span>
      <span className="min-w-0">
        <span dir="auto" className="block truncate text-sm font-semibold">
          {title}
        </span>
        <span className="block text-xs text-[var(--ton-text-2)]">
          {caption}
        </span>
      </span>
    </span>
  )
}

function Picture({
  url,
  alt,
  kind,
  onError,
}: {
  url: string
  alt: string
  kind: string
  onError: () => void
}) {
  const [large, setLarge] = useState(false)
  const size = kind === "sticker" ? "max-h-32" : "max-h-64"
  return (
    <button
      type="button"
      aria-expanded={large}
      aria-label={large ? `Shrink ${alt}` : `Enlarge ${alt}`}
      className={large ? "block cursor-zoom-out" : "block cursor-zoom-in"}
      onClick={() => setLarge(!large)}
    >
      <img
        src={url}
        alt={alt}
        loading="lazy"
        onError={onError}
        className={`min-h-12 max-w-full rounded-xl ${large ? "" : size}`}
      />
    </button>
  )
}

/** Fetched whole and played from memory: seeking then works in every browser,
 * though the bot answers no range requests. */
function Player({
  url,
  view,
  kind,
  file,
  onError,
}: {
  url: string
  view: "video" | "audio"
  kind: string
  file: ChatFile
  onError: () => void
}) {
  const [state, setState] = useState<"idle" | "loading" | { src: string }>(
    "idle"
  )
  const src = typeof state === "object" ? state.src : null
  useEffect(() => {
    if (src) return () => URL.revokeObjectURL(src)
  }, [src])

  const load = async () => {
    setState("loading")
    try {
      const res = await fetch(url, { credentials: "same-origin" })
      if (!res.ok) throw new Error(res.statusText)
      setState({ src: URL.createObjectURL(await res.blob()) })
    } catch {
      onError()
    }
  }

  if (src && view === "audio")
    return (
      <audio
        src={src}
        controls
        autoPlay
        onError={onError}
        className="w-64 max-w-full"
      />
    )
  if (src) {
    const silent = kind === "sticker" || kind === "animation"
    return (
      <video
        src={src}
        controls={!silent}
        autoPlay
        loop={silent}
        muted={silent}
        playsInline
        onError={onError}
        className={
          kind === "video_note"
            ? "size-56 rounded-full object-cover"
            : `max-w-full rounded-xl ${kind === "sticker" ? "max-h-32" : "max-h-80"}`
        }
      />
    )
  }
  return (
    <button
      type="button"
      onClick={load}
      disabled={state === "loading"}
      className="flex items-center gap-3 rounded-2xl p-1 text-left hover:bg-[var(--tk-fill)]"
    >
      <span className="ton-activity__icon" data-tone="blue">
        {state === "loading" ? (
          <TonSpinner size={20} />
        ) : (
          <HugeiconsIcon icon={PlayIcon} className="size-5" />
        )}
      </span>
      <span className="min-w-0">
        <span dir="auto" className="block truncate text-sm font-semibold">
          {file.name || kindLabel(kind)}
        </span>
        <span className="block text-xs text-[var(--ton-text-2)]">
          {details(file)}Play
        </span>
      </span>
    </button>
  )
}
