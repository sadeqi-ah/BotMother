import * as React from "react"

import { cn } from "@workspace/ui/lib/utils"
import { HugeiconsIcon } from "@hugeicons/react"
import { Loading03Icon } from "@hugeicons/core-free-icons"

// Icon libraries disagree on the types of strokeWidth and children.
type SpinnerProps = Omit<
  React.ComponentProps<"svg">,
  "strokeWidth" | "children"
>

function Spinner({ className, ...props }: SpinnerProps) {
  return (
    <HugeiconsIcon
      icon={Loading03Icon}
      strokeWidth={2}
      data-slot="spinner"
      role="status"
      aria-label="Loading"
      className={cn("size-4 animate-[spin_800ms_linear_infinite]", className)}
      {...props}
    />
  )
}

export { Spinner }
