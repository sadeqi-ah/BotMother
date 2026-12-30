/** The first letter of a name, as people see it (an emoji is one letter). */
export function initial(name: string) {
  return [...name.trim()][0]?.toUpperCase() ?? "?"
}

/** The address of a bot without the parts that are the same for all. */
export function host(url?: string) {
  if (!url) return ""
  try {
    return new URL(url).host
  } catch {
    return url
  }
}

/** "1 bot", "3 bots". */
export function plural(count: number, word: string) {
  return `${count.toLocaleString()} ${word}${count === 1 ? "" : "s"}`
}
