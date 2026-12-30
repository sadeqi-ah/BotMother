import type { MediaItem } from "@workspace/ui/components/media-viewer"

import { chat } from "./api"
import { kindLabel, mediaView, type ChatMessage } from "./chat"

/** A whole attachment, which comes through the bot. */
export async function fetchFile(url: string) {
  const res = await fetch(url, { credentials: "same-origin" })
  if (!res.ok) throw new Error(res.statusText)
  return res.blob()
}

/** What the viewer shows of a message, if it has a picture or a video. */
export function viewerItem(
  botId: string,
  { id, kind, file }: ChatMessage,
  title: string,
  description: string
): MediaItem | null {
  const type = file?.id ? mediaView(kind, file.mime) : "file"
  if (!file?.id || (type !== "image" && type !== "video")) return null
  const url = chat.fileUrl(botId, file.id)
  return {
    id,
    type,
    src: type === "video" ? () => fetchFile(url) : url,
    alt: kindLabel(kind),
    title,
    description,
    downloadName: file.name || kindLabel(kind),
  }
}
