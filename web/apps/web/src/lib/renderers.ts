// Pure utility functions for the 11 schema cell renderers.

export function getDottedValue(obj: unknown, path: string): unknown {
  if (obj === null || obj === undefined || typeof obj !== "object")
    return undefined
  if (!path) return undefined
  const parts = path.replace(/^\//, "").split(".")
  let curr: unknown = obj
  for (const p of parts) {
    if (curr === null || curr === undefined || typeof curr !== "object") {
      return undefined
    }
    curr = (curr as Record<string, unknown>)[p]
  }
  return curr
}

export function formatBytes(val: unknown): string {
  const n = typeof val === "number" ? val : Number(val)
  if (isNaN(n) || !isFinite(n)) return String(val ?? "—")
  if (n === 0) return "0 B"

  const isNeg = n < 0
  const abs = Math.abs(n)
  const units = ["B", "KiB", "MiB", "GiB", "TiB", "PiB"]
  const i = Math.min(Math.floor(Math.log2(abs) / 10), units.length - 1)
  const count = abs / Math.pow(1024, i)
  const formatted = i === 0 ? count.toFixed(0) : count.toFixed(1)
  return `${isNeg ? "-" : ""}${formatted} ${units[i]}`
}

export function formatDuration(val: unknown): string {
  const n = typeof val === "number" ? val : Number(val)
  if (isNaN(n) || !isFinite(n) || n < 0) return String(val ?? "—")

  const ms = Math.floor(n)
  if (ms < 1000) return `${ms}ms`

  const sec = ms / 1000
  if (sec < 60) return `${sec.toFixed(1)}s`

  const min = Math.floor(sec / 60)
  const remSec = Math.floor(sec % 60)
  if (min < 60) return `${min}m ${remSec.toString().padStart(2, "0")}s`

  const hr = Math.floor(min / 60)
  const remMin = min % 60
  return `${hr}h ${remMin.toString().padStart(2, "0")}m`
}

export function formatDatetime(val: unknown): string {
  if (val === null || val === undefined) return "—"
  const d = new Date(val as string | number)
  if (isNaN(d.getTime())) return String(val)
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(d)
}

export function formatRelativeTime(
  val: unknown,
  baseDate = new Date()
): string {
  if (val === null || val === undefined) return "—"
  const d = new Date(val as string | number)
  if (isNaN(d.getTime())) return String(val)

  const diffSec = Math.round((d.getTime() - baseDate.getTime()) / 1000)
  const absSec = Math.abs(diffSec)

  if (absSec < 5) return "just now"

  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" })
  if (absSec < 60) return rtf.format(diffSec, "second")
  const diffMin = Math.round(diffSec / 60)
  if (Math.abs(diffMin) < 60) return rtf.format(diffMin, "minute")
  const diffHr = Math.round(diffMin / 60)
  if (Math.abs(diffHr) < 24) return rtf.format(diffHr, "hour")
  const diffDays = Math.round(diffHr / 24)
  return rtf.format(diffDays, "day")
}

export function formatMoney(val: unknown): string {
  const n = typeof val === "number" ? val : Number(val)
  if (isNaN(n) || !isFinite(n)) return String(val ?? "—")
  return new Intl.NumberFormat().format(n)
}

/**
 * Convention:
 * - If 0 < val <= 1, treated as fractional ratio (multiplied by 100).
 * - Otherwise treated as raw percentage number (e.g. 75 -> 75%).
 * - Progress bar visual clamp is [0, 100].
 */
export function formatPercent(val: unknown): { display: string; pct: number } {
  const n = typeof val === "number" ? val : Number(val)
  if (isNaN(n) || !isFinite(n)) {
    return { display: String(val ?? "—"), pct: 0 }
  }
  const pct = n > 0 && n <= 1 ? n * 100 : n
  const clamped = Math.max(0, Math.min(100, pct))
  const display = `${pct % 1 === 0 ? pct.toFixed(0) : pct.toFixed(1)}%`
  return { display, pct: clamped }
}

export function djb2(str: string): number {
  let hash = 5381
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) + hash + str.charCodeAt(i)
    hash |= 0
  }
  return Math.abs(hash)
}

export function djb2BadgeVariant(
  str: string
): "default" | "secondary" | "info" {
  const variants: ("default" | "secondary" | "info")[] = [
    "secondary",
    "info",
    "default",
  ]
  const idx = djb2(str) % variants.length
  return variants[idx]
}
