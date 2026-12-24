import { createContext, useContext } from "react"

import type { SchemaDocument } from "./schema"

// The active bot and its schema, for components far below the workspace that
// follow a declaration to another resource (profile cards, option pickers).
export const BotSchemaContext = createContext<{
  botId: string
  schema: SchemaDocument
  /** Opens the chat with a Telegram user. Absent when the bot declares no
   * chat or the session may not read it. */
  openChat?: (userId: string) => void
} | null>(null)

export const useBotSchema = () => useContext(BotSchemaContext)
