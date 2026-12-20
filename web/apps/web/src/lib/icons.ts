// Resolves a Hugeicons export name (from schema.resource.icon) to its icon
// data. The schema carries only the string name; unknown/absent names fall
// back to a neutral default so a bad name never breaks the nav (fail-safe,
// same doctrine as failed probes → neutral state, not an error).
import * as HugeIcons from "@hugeicons/core-free-icons"
import { DashboardSquare01Icon } from "@hugeicons/core-free-icons"

// The Hugeicons icon data type is an array tuple; keep it loose here since the
// package ships thousands of named exports we index by string.
export type IconData = typeof DashboardSquare01Icon

export function resolveIcon(name?: string): IconData {
  if (name && Object.prototype.hasOwnProperty.call(HugeIcons, name)) {
    return (HugeIcons as Record<string, IconData>)[name]
  }
  return DashboardSquare01Icon
}
