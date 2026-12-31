import { useState, type ReactNode } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

import { bots } from "@/lib/api"
import { audienceReady } from "@/lib/audience"
import { useBotSchema } from "@/lib/botSchema"
import { useIdempotencyKey } from "@/lib/idempotency"
import { errorText } from "@/lib/error"
import { hasForm, type ActionTarget } from "@/lib/actionTarget"
import { ActionDialog } from "./ActionDialog"
import { schemaDefaults } from "@/lib/schemaDefaults"

/**
 * Runs declared actions through the signed panel proxy. An action with an
 * input_schema opens a form first, one marked confirm asks first, and any other
 * runs at once. `dialog` has to be rendered where it outlives the button or the
 * menu that starts the action.
 */
export function useAction(
  botId: string,
  onDone?: () => void
): {
  start: (target: ActionTarget) => void
  isRunning: boolean
  dialog: ReactNode
} {
  const queryClient = useQueryClient()
  const [target, setTarget] = useState<ActionTarget>()
  const [open, setOpen] = useState(false)
  const [formValue, setFormValue] = useState<Record<string, unknown>>({})
  const idem = useIdempotencyKey()
  const fields = useBotSchema()?.schema.audience?.fields

  const run = useMutation({
    mutationFn: ({
      target: { action, resourceId, rowId, bulkIds },
      input,
    }: {
      target: ActionTarget
      input: Record<string, unknown>
    }) => {
      const body =
        bulkIds && action.ids_param
          ? { ...input, [action.ids_param]: bulkIds }
          : hasForm(action)
            ? input
            : undefined
      // Rows share this hook, and the same body on another row is another write.
      const key = idem.keyFor([action.id, rowId, body])
      if (resourceId && bulkIds)
        return bots.runBulkAction(botId, resourceId, action.id, body, key)
      if (resourceId && rowId != null)
        return bots.runRowAction(botId, resourceId, action.id, rowId, body, key)
      return bots.runGlobalAction(botId, action.id, body, key)
    },
    onSuccess: (_, { target }) => {
      toast.success(`${target.action.title} succeeded`)
      idem.reset()
      setOpen(false)
      // Invalidate any cached resource view for this bot so the change shows.
      queryClient.invalidateQueries({ queryKey: ["resource", botId] })
      queryClient.invalidateQueries({ queryKey: ["resource-detail", botId] })
      onDone?.()
    },
    onError: (e, { target }) => {
      toast.error(`${target.action.title} failed`, {
        description: errorText(e),
      })
    },
  })

  const start = (next: ActionTarget) => {
    if (!hasForm(next.action) && !next.action.confirm)
      return run.mutate({ target: next, input: {} })
    idem.reset() // a freshly opened dialog is a new submission
    setFormValue(schemaDefaults(next.action.input_schema))
    setTarget(next)
    setOpen(true)
  }

  return {
    start,
    isRunning: run.isPending && !open,
    dialog: target && (
      <ActionDialog
        target={target}
        open={open}
        onOpenChange={setOpen}
        value={formValue}
        onChange={setFormValue}
        pending={run.isPending}
        disabled={!audienceReady(target.action.input_schema, formValue, fields)}
        onRun={() => run.mutate({ target, input: formValue })}
      />
    ),
  }
}
