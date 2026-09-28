import { HugeiconsIcon } from "@hugeicons/react"
import { CheckmarkCircle02Icon } from "@hugeicons/core-free-icons"

import { cn } from "@workspace/ui/lib/utils"
import { BOT_ICON_CHOICES } from "@/lib/bot-icons"
import { resolveIcon } from "@/lib/icons"

// A grid of curated Hugeicons for choosing a bot's display icon. Controlled:
// `value` is the selected Hugeicons export name (or ""), `onChange` reports the
// picked name. A later iteration may add an "upload a logo" tile here; the
// contract (a stored string) already tolerates swapping the resolver.
export function IconPicker({
  value,
  onChange,
}: {
  value: string
  onChange: (name: string) => void
}) {
  return (
    <div
      role="radiogroup"
      aria-label="Bot icon"
      className="grid grid-cols-8 gap-1.5"
    >
      {BOT_ICON_CHOICES.map((name) => {
        const selected = name === value
        return (
          <button
            key={name}
            type="button"
            role="radio"
            aria-checked={selected}
            title={name}
            onClick={() => onChange(name)}
            className={cn(
              "relative flex aspect-square items-center justify-center rounded-md border text-muted-foreground transition-colors",
              "hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              selected
                ? "border-primary bg-primary/10 text-foreground"
                : "border-border",
            )}
          >
            <HugeiconsIcon icon={resolveIcon(name)} className="size-4" />
            {selected && (
              <HugeiconsIcon
                icon={CheckmarkCircle02Icon}
                className="absolute -right-1 -top-1 size-3.5 rounded-full bg-background text-primary"
              />
            )}
          </button>
        )
      })}
    </div>
  )
}
