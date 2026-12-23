import { useState } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { Alert02Icon, FlashIcon } from "@hugeicons/core-free-icons"

import { toast } from "@workspace/ui/components/toast"

import { bots, ApiError } from "@/lib/api"
import { audienceReady } from "@/lib/audience"
import { useBotSchema } from "@/lib/botSchema"
import type { SchemaAction } from "@/lib/schema"
import { useCanWrite } from "@/lib/auth"
import { useIdempotencyKey } from "@/lib/idempotency"
import { TonButton, TonDialog } from "@/components/ton/ui"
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
  /** "link" = inline text action inside a table row; "button" = TON button. */
  appearance?: "link" | "button"
  tone?: "secondary" | "primary" | "danger"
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
  appearance = "button",
  tone = "secondary",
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
      toast.add({ title: `${action.title} succeeded`, type: "success" })
      idem.reset()
      setOpen(false)
      // Invalidate any cached resource view for this bot so the change shows.
      queryClient.invalidateQueries({ queryKey: ["resource", botId] })
      queryClient.invalidateQueries({ queryKey: ["resource-detail", botId] })
      onDone?.()
    },
    onError: (e) => {
      toast.add({
        title: `${action.title} failed`,
        description: e instanceof ApiError ? e.message : "Please try again.",
        type: "error",
      })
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

  const disabled = run.isPending || !canWrite
  const hint = !canWrite ? "Viewers cannot run actions" : undefined
  const target = bulkIds
    ? ` · ${bulkIds.length} selected`
    : rowId
      ? ` · ${rowId}`
      : ""

  return (
    <>
      {appearance === "link" ? (
        <button
          type="button"
          className="ton-link"
          disabled={disabled}
          title={hint}
          onClick={fire}
        >
          {action.title}
        </button>
      ) : (
        <TonButton tone={tone} disabled={disabled} title={hint} onClick={fire}>
          {action.title}
        </TonButton>
      )}

      {needsDialog && (
        <TonDialog
          open={open}
          onOpenChange={setOpen}
          icon={action.confirm ? Alert02Icon : FlashIcon}
          tone={action.confirm ? "red" : "blue"}
          title={`${action.title}${target}`}
          description={
            action.confirm
              ? "This runs on the bot and can't be undone. The result is logged to Audit."
              : "Runs on the bot. The result is logged to Audit."
          }
          footer={
            <>
              <TonButton
                tone="ghost"
                onClick={() => setOpen(false)}
                disabled={run.isPending}
              >
                Cancel
              </TonButton>
              <TonButton
                loading={run.isPending}
                tone={action.confirm ? "danger" : "primary"}
                disabled={run.isPending || !ready}
                onClick={() => run.mutate(formValue)}
              >
                {action.title}
              </TonButton>
            </>
          }
        >
          {hasForm && (
            <SchemaForm
              schema={action.input_schema}
              value={formValue}
              onChange={setFormValue}
            />
          )}
        </TonDialog>
      )}
    </>
  )
}
