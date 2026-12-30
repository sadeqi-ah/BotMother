import type { FleetBot } from "./api"

type Variant = "success" | "warning" | "destructive" | "info" | "secondary"

/** The badge of what an operator set a bot to. */
export const STATUS_VARIANT: Record<string, Variant> = {
  active: "success",
  paused: "warning",
  pending: "info",
  archived: "destructive",
}

/** The badge of what the panel measured. Unknown says so, never healthy. */
export const HEALTH: Record<
  FleetBot["health"],
  { label: string; variant: Variant }
> = {
  ok: { label: "Healthy", variant: "success" },
  degraded: { label: "Degraded", variant: "warning" },
  down: { label: "Down", variant: "destructive" },
  unknown: { label: "Unknown", variant: "secondary" },
}
