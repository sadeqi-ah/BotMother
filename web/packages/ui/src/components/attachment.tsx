import * as React from "react"

import { cn } from "@workspace/ui/lib/utils"
import { HugeiconsIcon } from "@hugeicons/react"
import { File02Icon, Cancel01Icon } from "@hugeicons/core-free-icons"

/** A file in a chat or in a prompt. For files being sent, use FileUploadItem. */
function Attachment({
  className,
  name,
  detail,
  src,
  icon,
  onRemove,
  removeLabel = "Remove",
  ...props
}: Omit<React.ComponentProps<"div">, "children"> & {
  name: string
  /** Such as its size. */
  detail?: React.ReactNode
  /** A picture of it. */
  src?: string
  /** In place of the page that stands for a file. */
  icon?: React.ReactNode
  onRemove?: () => void
  /** The name of the button, for screen readers. */
  removeLabel?: string
}) {
  return (
    <div
      data-slot="attachment"
      className={cn(
        "flex max-w-full min-w-0 items-center gap-2.5 rounded-[calc(var(--radius-card,24px)-4px)] bg-secondary p-2 text-foreground",
        !onRemove && "pe-4",
        className
      )}
      {...props}
    >
      <span
        aria-hidden
        className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-[var(--primary-tint,color-mix(in_srgb,var(--primary)_20%,transparent))] text-[color:var(--primary-tint-foreground,var(--primary))] [&_svg]:size-[18px]"
      >
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt="" className="size-full object-cover" />
        ) : (
          (icon ?? <HugeiconsIcon icon={File02Icon} strokeWidth={2} />)
        )}
      </span>
      <span className="flex min-w-0 flex-col">
        <span
          dir="auto"
          className="max-w-full self-start truncate text-[15px]/5 font-bold"
        >
          {name}
        </span>
        {detail && (
          <span className="truncate text-[13px]/4 font-medium text-muted-foreground">
            {detail}
          </span>
        )}
      </span>
      {onRemove && (
        <button
          type="button"
          aria-label={`${removeLabel}: ${name}`}
          onClick={onRemove}
          className="relative flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground outline-hidden transition-colors duration-150 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:after:absolute pointer-coarse:after:-inset-2 [&_svg]:size-4"
        >
          <HugeiconsIcon icon={Cancel01Icon} strokeWidth={2} aria-hidden />
        </button>
      )}
    </div>
  )
}

export { Attachment }
