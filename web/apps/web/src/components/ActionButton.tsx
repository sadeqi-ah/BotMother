import { useState, type ComponentProps } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

import { Button } from "@workspace/ui/components/button"

import { bots } from "@/lib/api"
import { audienceReady } from "@/lib/audience"
import { useBotSchema } from "@/lib/botSchema"
import type { SchemaAction } from "@/lib/schema"
import { useCanWrite } from "@/lib/auth"
import { useIdempotencyKey } from "@/lib/idempotency"
import { errorText } from "@/lib/error"
import { ConfirmDialog, FormDialog } from "@/components/page"
import { SchemaForm } from "./SchemaForm"
import { schemaDefaults } from "@/lib/schemaDefaults"

interface ActionButtonProps {
  botId: string
  action: SchemaAction
  // Row actions carry resourceId + rowId; a global action leaves both undefined.
  resourceId?: string
  rowId?: string
  /** Ids of the picked rows, for a bulk action of resourceId. */
  bulkIds?: unknown[]
  variant?: ComponentProps<typeof Button>["variant"]
  // Called after a successful action so the caller can refetch the affected view.
  onDone?: () => void
}

// ActionButton renders a single declared action. If the action has an
// input_schema it opens a form dialog; if it is marked confirm it opens a
// confirmation dialog; a plain action fires immediately. All calls go through
// the signed panel proxy.
export function ActionButton({
  botId,
  action,
  resourceId,
  rowId,
  bulkIds,
  variant = "secondary",
  onDone,
}: ActionButtonProps) {
  const queryClient = useQueryClient()
  const canWrite = useCanWrite()
  const hasForm =
    !!action.input_schema?.properties &&
    Object.keys(action.input_schema.properties).length > 0
  const needsDialog = hasForm || !!action.confirm

  const [open, setOpen] = useState(false)
  const [formValue, setFormValue] = useState<Record<string, unknown>>({})
  const idem = useIdempotencyKey()
  const fields = useBotSchema()?.schema.audience?.fields
  const ready = audienceReady(action.input_schema, formValue, fields)

  const run = useMutation({
    mutationFn: (input: Record<string, unknown>) => {
      const body =
        bulkIds && action.ids_param
          ? { ...input, [action.ids_param]: bulkIds }
          : hasForm
            ? input
            : undefined
      const key = idem.keyFor(body)
      if (resourceId && bulkIds)
        return bots.runBulkAction(botId, resourceId, action.id, body, key)
      if (resourceId && rowId != null) {
        return bots.runRowAction(botId, resourceId, action.id, rowId, body, key)
      }
      return bots.runGlobalAction(botId, action.id, body, key)
    },
    onSuccess: () => {
      toast.success(`${action.title} succeeded`)
      idem.reset()
      setOpen(false)
      // Invalidate any cached resource view for this bot so the change shows.
      queryClient.invalidateQueries({ queryKey: ["resource", botId] })
      queryClient.invalidateQueries({ queryKey: ["resource-detail", botId] })
      onDone?.()
    },
    onError: (e) => {
      toast.error(`${action.title} failed`, { description: errorText(e) })
    },
  })

  const fire = (e: React.MouseEvent) => {
    e.stopPropagation()
    if (needsDialog) {
      idem.reset() // a freshly opened dialog is a new submission
      setFormValue(schemaDefaults(action.input_schema))
      setOpen(true)
    } else run.mutate({})
  }

  const hint = !canWrite ? "Viewers cannot run actions" : undefined
  const target = bulkIds
    ? ` · ${bulkIds.length} selected`
    : rowId
      ? ` · ${rowId}`
      : ""

  return (
    <>
      <Button
        type="button"
        size="sm"
        variant={variant}
        loading={run.isPending && !needsDialog}
        disabled={!canWrite}
        title={hint}
        onClick={fire}
      >
        {action.title}
      </Button>

      {action.confirm && !hasForm && (
        <ConfirmDialog
          open={open}
          onOpenChange={setOpen}
          title={`${action.title}${target}?`}
          description="This runs on the bot and can't be undone. The result is logged to Audit."
          confirmLabel={action.title}
          pending={run.isPending}
          onConfirm={() => run.mutate(formValue)}
        />
      )}
      {hasForm && (
        <FormDialog
          open={open}
          onOpenChange={setOpen}
          title={`${action.title}${target}`}
          description={
            action.confirm
              ? "This runs on the bot and can't be undone. The result is logged to Audit."
              : "Runs on the bot. The result is logged to Audit."
          }
          footer={
            <Button
              loading={run.isPending}
              variant={action.confirm ? "destructive" : "default"}
              disabled={!ready}
              onClick={() => run.mutate(formValue)}
            >
              {action.title}
            </Button>
          }
        >
          <SchemaForm
            schema={action.input_schema}
            value={formValue}
            onChange={setFormValue}
          />
        </FormDialog>
      )}
    </>
  )
}
