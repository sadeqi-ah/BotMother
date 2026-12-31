import { Moon02Icon, Sun03Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"

import { Button } from "@workspace/ui/components/button"

function toggleTheme() {
  const isDark = document.documentElement.classList.toggle("dark")
  try {
    localStorage.setItem("theme", isDark ? "dark" : "light")
  } catch {
    // Private windows may refuse. The choice then lasts for this page.
  }
}

/** Switches the theme in a circle that grows from the button. */
async function revealTheme(button: HTMLElement) {
  if (
    !document.startViewTransition ||
    matchMedia("(prefers-reduced-motion: reduce)").matches
  )
    return toggleTheme()

  const { x, y, width, height } = button.getBoundingClientRect()
  const [centerX, centerY] = [x + width / 2, y + height / 2]
  // As far as the farthest corner of the window.
  const radius = Math.hypot(
    Math.max(centerX, window.innerWidth - centerX),
    Math.max(centerY, window.innerHeight - centerY)
  )
  const root = document.documentElement
  root.style.setProperty(
    "--old-background",
    getComputedStyle(document.body).backgroundColor
  )

  try {
    await document.startViewTransition(toggleTheme).ready
  } catch {
    // Skipped, for example by a second press. The theme changes all the same.
    return
  }
  root.animate(
    {
      clipPath: [0, radius].map(
        (size) => `circle(${size}px at ${centerX}px ${centerY}px)`
      ),
    },
    {
      duration: 550,
      easing: "cubic-bezier(0.4, 0, 0.2, 1)",
      pseudoElement: "::view-transition-new(root)",
    }
  )
}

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
      onClick={(event) => void revealTheme(event.currentTarget)}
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
