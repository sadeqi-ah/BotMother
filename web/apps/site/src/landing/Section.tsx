import type { ComponentProps, ReactNode } from "react"

import { cn } from "@workspace/ui/lib/utils"

/** A part of the landing page, as wide as the bar at the top. */
export function Section({ className, ...props }: ComponentProps<"section">) {
  return (
    <section
      className={cn(
        "mx-auto w-full max-w-7xl scroll-mt-14 px-5 py-9 md:px-6 md:py-16",
        className
      )}
      {...props}
    />
  )
}

export function SectionHeading({
  title,
  children,
  className,
}: {
  title: string
  children: ReactNode
  className?: string
}) {
  return (
    <div className={cn("flex max-w-190 flex-col gap-3.5", className)}>
      <h2 className="type-h2">{title}</h2>
      <p className="type-lead">{children}</p>
    </div>
  )
}
