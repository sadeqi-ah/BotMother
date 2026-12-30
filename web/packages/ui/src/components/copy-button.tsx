import * as React from "react"

import { cn } from "@workspace/ui/lib/utils"
import { Button } from "@workspace/ui/components/button"
import { HugeiconsIcon } from "@hugeicons/react"
import { Copy01Icon, Tick02Icon } from "@hugeicons/core-free-icons"

/** How long the button says that it copied. */
const copiedTime = 2000

type CopyButtonProps = Omit<
  React.ComponentProps<typeof Button>,
  "value" | "asChild"
> & {
  /** What is copied. */
  value: string
  /** Replaces the text for a moment, and is read out. */
  copiedLabel?: string
  /** Also called when it failed, so the app can say so. */
  onCopied?: (copied: boolean) => void
}

/** With text, or as an icon in one of the icon sizes, with an aria-label. */
function CopyButton({
  value,
  copiedLabel = "Copied",
  onCopied,
  onClick,
  size = "default",
  children,
  className,
  ...props
}: CopyButtonProps) {
  const [copied, setCopied] = React.useState(false)
  const timerRef = React.useRef<ReturnType<typeof setTimeout>>(undefined)
  const iconOnly = size?.startsWith("icon")

  React.useEffect(() => () => clearTimeout(timerRef.current), [])

  const copy = async () => {
    const done = await copyText(value)
    onCopied?.(done)
    clearTimeout(timerRef.current)
    setCopied(done)
    if (done) timerRef.current = setTimeout(() => setCopied(false), copiedTime)
  }

  // Both texts are in one place, so the button keeps its width.
  return (
    <>
      <Button
        type="button"
        data-slot="copy-button"
        data-copied={copied || undefined}
        size={size}
        className={cn("group/copy", className)}
        onClick={(event) => {
          onClick?.(event)
          if (!event.defaultPrevented) copy()
        }}
        {...props}
      >
        <span className="grid place-items-center *:col-start-1 *:row-start-1 *:flex *:items-center *:gap-2 *:transition-[opacity,scale,visibility] *:duration-200 motion-reduce:*:transition-none">
          <span className="group-data-copied/copy:invisible group-data-copied/copy:opacity-0 motion-safe:group-data-copied/copy:scale-75">
            {iconOnly
              ? (children ?? (
                  <HugeiconsIcon
                    icon={Copy01Icon}
                    strokeWidth={2}
                    aria-hidden
                  />
                ))
              : (children ?? "Copy")}
          </span>
          <span className="not-group-data-copied/copy:invisible not-group-data-copied/copy:opacity-0 motion-safe:not-group-data-copied/copy:scale-75">
            <HugeiconsIcon icon={Tick02Icon} strokeWidth={2} aria-hidden />
            {!iconOnly && copiedLabel}
          </span>
        </span>
      </Button>
      <span role="status" className="sr-only">
        {copied && copiedLabel}
      </span>
    </>
  )
}

/** False when the browser refuses, as in a frame without the permission. */
async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    // Older web views, and pages without https, only have the old way.
    const answer = (event: ClipboardEvent) => {
      event.clipboardData?.setData("text/plain", text)
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    document.addEventListener("copy", answer, true)
    try {
      return document.execCommand("copy")
    } catch {
      return false
    } finally {
      document.removeEventListener("copy", answer, true)
    }
  }
}

export { CopyButton }
