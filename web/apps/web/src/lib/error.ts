import { ApiError } from "./api"

/** What went wrong, as the panel or the bot said it. */
export function errorText(error: unknown, fallback = "Please try again.") {
  return error instanceof ApiError ? error.message : fallback
}
