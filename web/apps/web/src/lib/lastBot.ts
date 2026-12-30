// The last bot workspace the user opened, so workspace-level pages (Fleet,
// Members, Audit) can offer "Back to <bot>".
const KEY = "botmother.lastBot"

export function rememberBot(id: string, name: string) {
  localStorage.setItem(KEY, JSON.stringify({ id, name }))
}

export function lastBot(): { id: string; name: string } | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null")
    return v && typeof v.id === "string" && typeof v.name === "string"
      ? v
      : null
  } catch {
    return null
  }
}
