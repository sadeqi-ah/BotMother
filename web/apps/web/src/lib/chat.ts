// Shapes of the bot's chat endpoints (docs/07, DECISIONS L52). They are fixed by
// the panel, unlike resources: a bot declares only where they live.

export type ChatFrom = "user" | "bot" | "operator"

export interface ChatLast {
  from: ChatFrom
  kind: string
  text?: string | null
  at: string
}

export interface Conversation {
  id: string
  name: string
  username?: string | null
  unread: number
  last: ChatLast | null
}

export interface ChatFile {
  /** Absent when the bot cannot download it (Telegram's 20 MB limit). */
  id?: string | null
  name?: string | null
  mime?: string | null
  size?: number | null
  duration?: number | null
}

export interface ChatMessage {
  id: string
  from: ChatFrom
  kind: string
  text?: string | null
  at: string
  edited?: boolean
  status?: "pending" | "failed" | null
  error?: string | null
  reply_to?: { id: string; from: ChatFrom; kind: string; text?: string } | null
  file?: ChatFile | null
}

export interface ConversationPage {
  items: Conversation[]
  next_cursor: string | null
  unread: number
}

export interface MessagePage {
  items: ChatMessage[]
  next_cursor: string | null
}

const KIND_LABELS: Record<string, string> = {
  photo: "Photo",
  video: "Video",
  video_note: "Video message",
  animation: "GIF",
  voice: "Voice message",
  audio: "Audio",
  document: "File",
  sticker: "Sticker",
  contact: "Contact",
  location: "Location",
}

/** "Voice message"; a kind the panel does not know is shown by its name. */
export function kindLabel(kind: string): string {
  if (KIND_LABELS[kind]) return KIND_LABELS[kind]
  const words = kind.replaceAll("_", " ").trim()
  return words ? words[0].toUpperCase() + words.slice(1) : "Message"
}

/** One line for the conversation list and for quotes. */
export function previewText(m: { kind: string; text?: string | null }): string {
  const text = (m.text ?? "").replace(/\s+/g, " ").trim()
  if (m.kind === "text") return text
  return text ? `${kindLabel(m.kind)}: ${text}` : kindLabel(m.kind)
}

export type MediaView = "image" | "video" | "audio" | "file"

/** How an attachment is shown. Only types the browser can show safely; any
 * other file is a download. */
export function mediaView(kind: string, mime?: string | null): MediaView {
  const type = (mime ?? "").split(";")[0].trim().toLowerCase()
  if (/^image\/(jpeg|png|webp|gif)$/.test(type)) return "image"
  if (/^video\/(mp4|webm|quicktime)$/.test(type)) return "video"
  if (type.startsWith("audio/")) return "audio"
  if (type) return "file"
  if (kind === "photo") return "image"
  if (["video", "video_note", "animation"].includes(kind)) return "video"
  if (["voice", "audio"].includes(kind)) return "audio"
  return "file"
}

/** 75 -> "1:15". */
export function playTime(seconds: number): string {
  const s = Math.max(0, Math.round(seconds))
  const rest = String(s % 60).padStart(2, "0")
  const min = Math.floor(s / 60)
  if (min < 60) return `${min}:${rest}`
  return `${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")}:${rest}`
}

/** Pages overlap when a message arrives between two requests; keep the first
 * (newest) copy of each. */
export function flatten<T extends { id: string }>(
  pages: { items: T[] }[] | undefined
): T[] {
  const seen = new Set<string>()
  const out: T[] = []
  for (const page of pages ?? [])
    for (const item of page.items)
      if (!seen.has(item.id)) {
        seen.add(item.id)
        out.push(item)
      }
  return out
}
