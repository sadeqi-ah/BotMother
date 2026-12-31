import type { ComponentProps } from "react"

import { Button } from "@workspace/ui/components/button"

import { useCanWrite } from "@/lib/auth"
import type { ActionTarget } from "@/lib/actionTarget"
import { useAction } from "./useAction"

interface ActionButtonProps extends ActionTarget {
  botId: string
  variant?: ComponentProps<typeof Button>["variant"]
  // Called after a successful action so the caller can refetch the affected view.
  onDone?: () => void
}

/** A button for a single declared action. */
export function ActionButton({
  botId,
  variant = "secondary",
  onDone,
  ...target
}: ActionButtonProps) {
  const canWrite = useCanWrite()
  const { start, isRunning, dialog } = useAction(botId, onDone)
  return (
    <>
      <Button
        type="button"
        size="sm"
        variant={variant}
        loading={isRunning}
        disabled={!canWrite}
        title={canWrite ? undefined : "Viewers cannot run actions"}
        onClick={() => start(target)}
      >
        {target.action.title}
      </Button>
      {dialog}
    </>
  )
}
