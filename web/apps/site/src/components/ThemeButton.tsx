import { Moon02Icon, Sun03Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"

import { Button } from "@workspace/ui/components/button"

/**
 * The class on <html> is the state, set before the first paint by index.html.
 * CSS picks the icon from it, so prerendered pages match in both themes.
 */
export function ThemeButton() {
  return (
    <Button
      size="icon-sm"
      variant="ghost"
      aria-label="Switch between light and dark"
      onClick={() => {
        const isDark = document.documentElement.classList.toggle("dark")
        try {
          localStorage.setItem("theme", isDark ? "dark" : "light")
        } catch {
          // Private windows may refuse. The choice then lasts for this page.
        }
      }}
    >
      <HugeiconsIcon
        icon={Moon02Icon}
        strokeWidth={2}
        aria-hidden
        className="size-5 dark:hidden"
      />
      <HugeiconsIcon
        icon={Sun03Icon}
        strokeWidth={2}
        aria-hidden
        className="size-5 not-dark:hidden"
      />
    </Button>
  )
}
