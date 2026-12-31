// Short, operator-friendly timestamps shared by the pages.

function sameDay(a: Date, b: Date) {
  return a.toDateString() === b.toDateString()
}

export function clock(iso: string) {
  return new Date(iso).toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })
}

/** "Today", "Yesterday", or "Mon, Dec 16". */
export function dayLabel(iso: string) {
  const d = new Date(iso)
  const now = new Date()
  const y = new Date(now)
  y.setDate(now.getDate() - 1)
  if (sameDay(d, now)) return "Today"
  if (sameDay(d, y)) return "Yesterday"
  return d.toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  })
}

/** "Today 14:02", "Yesterday 18:30", "Dec 18 15:20". */
export function stamp(iso: string) {
  const day = dayLabel(iso)
  const label =
    day === "Today" || day === "Yesterday"
      ? day
      : new Date(iso).toLocaleDateString(undefined, {
          month: "short",
          day: "numeric",
        })
  return `${label} ${clock(iso)}`
}

/** "12s ago", "4m ago", "3h ago", "2d ago". */
export function ago(iso?: string) {
  if (!iso) return "never"
  const s = Math.max(
    0,
    Math.round((Date.now() - new Date(iso).getTime()) / 1000)
  )
  if (s < 60) return `${s}s ago`
  if (s < 3600) return `${Math.round(s / 60)}m ago`
  if (s < 86_400) return `${Math.round(s / 3600)}h ago`
  return `${Math.round(s / 86_400)}d ago`
}
