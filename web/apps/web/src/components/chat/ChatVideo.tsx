import { useEffect, useState } from "react"
import { HugeiconsIcon } from "@hugeicons/react"
import { PlayIcon } from "@hugeicons/core-free-icons"

import { Button } from "@workspace/ui/components/button"

/** The browser's own player, until CaratUI has a video for chats. Fetched whole
 * and played from memory: seeking then works in every browser, though the bot
 * answers no range requests. */
export function ChatVideo({
  load,
  kind,
  label,
  onError,
}: {
  load: () => Promise<Blob>
  kind: string
  label: string
  onError: () => void
}) {
  const [src, setSrc] = useState<string | null>(null)
  const [isLoading, setLoading] = useState(false)
  useEffect(() => {
    if (src) return () => URL.revokeObjectURL(src)
  }, [src])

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
            : "max-h-80 max-w-full rounded-2xl"
        }
      />
    )
  }
  return (
    <Button
      type="button"
      variant="secondary"
      loading={isLoading}
      onClick={() => {
        setLoading(true)
        load().then((blob) => setSrc(URL.createObjectURL(blob)), onError)
      }}
    >
      <HugeiconsIcon icon={PlayIcon} strokeWidth={2} />
      {label}
    </Button>
  )
}
