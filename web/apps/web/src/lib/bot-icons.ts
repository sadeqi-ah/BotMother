// A small curated palette of Hugeicons for choosing a bot's icon. The full
// package ships ~6000 icons; a scrolling grid of all of them is noise for a
// bot avatar, so we offer a sensible shortlist. The stored value is the
// Hugeicons export name (string) — the same contract as schema resource icons.
// The shortlist is statically imported in icons.ts (QUICK_ICONS), so picking
// and showing a bot icon never downloads the full icon set.
import { QUICK_ICONS } from "./icons"

export const BOT_ICON_CHOICES: string[] = Object.keys(QUICK_ICONS)
