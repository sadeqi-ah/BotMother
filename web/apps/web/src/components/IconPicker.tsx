import { HugeiconsIcon } from "@hugeicons/react"

import {
  ToggleGroup,
  ToggleGroupItem,
} from "@workspace/ui/components/toggle-group"

import { BOT_ICON_CHOICES } from "@/lib/bot-icons"
import { resolveIcon } from "@/lib/icons"

/** "Rocket01Icon" → "Rocket", for people who cannot see it. */
const nameOf = (icon: string) =>
  icon
    .replace(/(\d+)?Icon$/, "")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .trim()

// Chooses a bot's icon. `value` is the name of a Hugeicons export (or "").
export function IconPicker({
  value,
  onChange,
  disabled,
  "aria-labelledby": labelledBy,
}: {
  value: string
  onChange: (name: string) => void
  disabled?: boolean
  "aria-labelledby"?: string
}) {
  return (
    <ToggleGroup
      type="single"
      size="icon"
      aria-labelledby={labelledBy}
      value={value}
      disabled={disabled}
      // Pressing the chosen one again would leave the bot without an icon.
      onValueChange={(name) => name && onChange(name)}
    >
      {BOT_ICON_CHOICES.map((name) => (
        <ToggleGroupItem key={name} value={name} aria-label={nameOf(name)}>
          <HugeiconsIcon icon={resolveIcon(name)} strokeWidth={2} />
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}
