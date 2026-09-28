// A small curated palette of Hugeicons for choosing a bot's icon. The full
// package ships ~6000 icons; a scrolling grid of all of them is noise for a
// bot avatar, so we offer a sensible shortlist. The stored value is the
// Hugeicons export name (string) — the same contract as schema resource icons,
// resolved at render time via resolveIcon() with a safe default.
//
// ponytail: fixed shortlist, no search-all-6000. Add a filter input + full
// index when operators ask for more than these.
export const BOT_ICON_CHOICES: string[] = [
  "RoboticIcon",
  "AiChat02Icon",
  "BubbleChatIcon",
  "TelegramIcon",
  "Rocket01Icon",
  "FlashIcon",
  "StarIcon",
  "Fire02Icon",
  "Diamond01Icon",
  "CrownIcon",
  "ShieldIcon",
  "GlobalIcon",
  "Wallet01Icon",
  "CreditCardIcon",
  "ShoppingBag01Icon",
  "Ticket01Icon",
  "Layers01Icon",
  "ServerStack01Icon",
  "CloudIcon",
  "PackageIcon",
  "UserMultiple02Icon",
  "GameController01Icon",
  "MusicNote01Icon",
  "CubeIcon",
]
