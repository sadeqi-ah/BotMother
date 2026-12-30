// Resolves a Hugeicons export name (schema resource.icon, bot.icon) to its icon
// data. The schema carries only the string name; unknown/absent names fall
// back to a neutral default so a bad name never breaks the nav (fail-safe,
// same doctrine as failed probes → neutral state, not an error).
//
// The full package is ~6 MB of icon data, so it is never imported whole. Bot
// avatars come from a fixed shortlist (bot-icons.ts) imported statically; any
// other name is fetched on demand, one icon at a time, via the package loader.
import { useEffect, useSyncExternalStore } from "react"
import {
  AiChat02Icon,
  BubbleChatIcon,
  CloudIcon,
  CreditCardIcon,
  CrownIcon,
  CubeIcon,
  DashboardSquare01Icon,
  Diamond01Icon,
  Fire02Icon,
  FlashIcon,
  GameController01Icon,
  GlobalIcon,
  Layers01Icon,
  MusicNote01Icon,
  PackageIcon,
  RoboticIcon,
  Rocket01Icon,
  ServerStack01Icon,
  ShieldIcon,
  ShoppingBag01Icon,
  StarIcon,
  TelegramIcon,
  Ticket01Icon,
  UserMultiple02Icon,
  Wallet01Icon,
} from "@hugeicons/core-free-icons"

export type IconData = typeof DashboardSquare01Icon

/** Bot-avatar shortlist, available without loading the full icon set. */
export const QUICK_ICONS: Record<string, IconData> = {
  RoboticIcon,
  AiChat02Icon,
  BubbleChatIcon,
  TelegramIcon,
  Rocket01Icon,
  FlashIcon,
  StarIcon,
  Fire02Icon,
  Diamond01Icon,
  CrownIcon,
  ShieldIcon,
  GlobalIcon,
  Wallet01Icon,
  CreditCardIcon,
  ShoppingBag01Icon,
  Ticket01Icon,
  Layers01Icon,
  ServerStack01Icon,
  CloudIcon,
  PackageIcon,
  UserMultiple02Icon,
  GameController01Icon,
  MusicNote01Icon,
  CubeIcon,
}

const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k)

// Icons fetched on demand via the package loader (one tiny chunk per icon; the
// loader's own name→import map is itself a lazy chunk). `null` = not an icon.
const loaded = new Map<string, IconData | null>()
const pending = new Set<string>()
let version = 0
const listeners = new Set<() => void>()

function load(names: string[]) {
  const todo = names.filter((n) => !loaded.has(n) && !pending.has(n))
  if (todo.length === 0) return
  todo.forEach((n) => pending.add(n))
  void import("@hugeicons/core-free-icons/loader").then(
    async ({ iconExists, loadIcon }) => {
      await Promise.all(
        todo.map(async (n) => {
          try {
            loaded.set(
              n,
              iconExists(n) ? ((await loadIcon(n)) as IconData) : null
            )
          } catch {
            loaded.set(n, null)
          } finally {
            pending.delete(n)
          }
        })
      )
      version++
      listeners.forEach((l) => l())
    }
  )
}

/** Synchronous lookup: shortlist, then anything already loaded, else the default. */
export function resolveIcon(name?: string): IconData {
  if (!name) return DashboardSquare01Icon
  if (has(QUICK_ICONS, name)) return QUICK_ICONS[name]
  return loaded.get(name) ?? DashboardSquare01Icon
}

/**
 * Use in components that render schema-named icons. Loads any name outside
 * the shortlist and re-renders when it arrives (the default icon shows until
 * then, and stays for names that are not Hugeicons exports).
 */
export function useIconResolver(
  names: (string | undefined)[]
): typeof resolveIcon {
  useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    () => version
  )
  const missing = names.filter(
    (n): n is string => !!n && !has(QUICK_ICONS, n) && !loaded.has(n)
  )
  const key = missing.join("|")
  useEffect(() => {
    if (key) load(key.split("|"))
  }, [key])
  return resolveIcon
}
