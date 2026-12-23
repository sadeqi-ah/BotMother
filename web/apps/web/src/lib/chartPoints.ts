import { formatBytes, formatDuration, formatMoney } from "./renderers.ts"

export interface ChartPoint {
  x: string
  y: number
}

/** The points a bot answered a declared chart with; null = not the shape. */
export function parsePoints(data: unknown): ChartPoint[] | null {
  const raw = (data as { points?: unknown } | null | undefined)?.points
  if (!Array.isArray(raw)) return null
  const out: ChartPoint[] = []
  for (const p of raw) {
    if (p?.x == null || typeof p.y !== "number" || !Number.isFinite(p.y))
      return null
    out.push({ x: String(p.x), y: p.y })
  }
  return out
}

export function formatPoint(render: string | undefined, y: number): string {
  if (render === "money") return formatMoney(y)
  if (render === "bytes") return formatBytes(y)
  if (render === "duration_ms") return formatDuration(y)
  return y.toLocaleString()
}
