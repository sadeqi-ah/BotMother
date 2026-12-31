import type { ComponentProps, ReactNode } from "react"

import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@workspace/ui/components/alert"

/** An alert that was always there, so screen readers do not announce it. */
export function Note({
  variant,
  title,
  children,
}: {
  variant: ComponentProps<typeof Alert>["variant"]
  title: string
  children: ReactNode
}) {
  return (
    <Alert role="note" variant={variant}>
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription>{children}</AlertDescription>
    </Alert>
  )
}
