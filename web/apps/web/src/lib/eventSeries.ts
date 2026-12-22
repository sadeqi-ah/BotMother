export interface DayCount {
  day: string // YYYY-MM-DD, UTC like the rollups
  count: number
}

const DAY = 86_400_000

// One entry per day of the window, oldest first, with zeros for quiet days, so
// a gap in the data reads as a gap instead of being squeezed out.
export function dailySeries(
  rollups: { type: string; day: string; count: number }[],
  type: string,
  days: number,
  now: number
): DayCount[] {
  const byDay = new Map<string, number>()
  for (const r of rollups)
    if (r.type === type) byDay.set(r.day, (byDay.get(r.day) ?? 0) + r.count)
  return Array.from({ length: days }, (_, i) => {
    const day = new Date(now - (days - 1 - i) * DAY).toISOString().slice(0, 10)
    return { day, count: byDay.get(day) ?? 0 }
  })
}

/** Smallest of 1, 2, 5, 10, 20, 50… that is >= max: a clean axis top. */
export function niceMax(max: number): number {
  if (max <= 1) return 1
  const p = 10 ** Math.floor(Math.log10(max))
  return [1, 2, 5, 10].map((m) => m * p).find((v) => v >= max)!
}
