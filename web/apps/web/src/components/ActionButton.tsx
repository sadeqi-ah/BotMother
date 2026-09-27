import { useState } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"

import { Button } from "@workspace/ui/components/button"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@workspace/ui/components/dialog"
import { toast } from "@workspace/ui/components/toast"

import { bots, ApiError } from "@/lib/api"
import type { SchemaAction } from "@/lib/schema"
import { useCanWrite } from "@/lib/auth"
import { SchemaForm } from "./SchemaForm"

interface ActionButtonProps {
  botId: string
  action: SchemaAction
  // Row actions carry resourceId + rowId; a global action leaves both undefined.
  resourceId?: string
  rowId?: string
  size?: "sm" | "default"
  variant?: "outline" | "secondary" | "destructive" | "ghost"
  // Called after a successful action so the caller can refetch the affected view.
  onDone?: () => void
}

// ActionButton renders a single declared action. If the action has an
// input_schema it opens a form dialog; if it is marked confirm it opens a
// confirmation dialog; a plain action fires immediately. All calls go through
// the signed panel proxy (bots.runRowAction / runGlobalAction).
export function ActionButton({
  botId,
  action,
  resourceId,
  rowId,
  size = "sm",
  variant = "outline",
  onDone,
}: ActionButtonProps) {
  const queryClient = useQueryClient()
  const canWrite = useCanWrite()
  const hasForm = !!action.input_schema?.properties &&
    Object.keys(action.input_schema.properties).length > 0
  const needsDialog = hasForm || !!action.confirm

  const [open, setOpen] = useState(false)
  const [formValue, setFormValue] = useState<Record<string, unknown>>({})

  const run = useMutation({
    mutationFn: (body: Record<string, unknown>) => {
      if (resourceId && rowId != null) {
        return bots.runRowAction(botId, resourceId, action.id, rowId, hasForm ? body : undefined)
      }
      return bots.runGlobalAction(botId, action.id, hasForm ? body : undefined)
    },
    onSuccess: () => {
      toast.add({ title: `${action.title} succeeded`, type: "success" })
      setOpen(false)
      setFormValue({})
      // Invalidate any cached resource view for this bot so the change shows.
      queryClient.invalidateQueries({ queryKey: ["resource", botId] })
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

  const fire = () => {
    if (needsDialog) setOpen(true)
    else run.mutate({})
  }

  return (
    <>
      <Button
        size={size}
        variant={variant}
        disabled={run.isPending || !canWrite}
        title={!canWrite ? "Viewers cannot run actions" : undefined}
        onClick={(e) => {
          e.stopPropagation()
          fire()
        }}
      >
        {action.title}
      </Button>

      {needsDialog && (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent className="sm:max-w-md" onClick={(e) => e.stopPropagation()}>
            <DialogHeader>
              <DialogTitle>{action.title}</DialogTitle>
              <DialogDescription>
                {action.confirm
                  ? "This action cannot be undone. Confirm to proceed."
                  : "Provide the required input, then run the action."}
              </DialogDescription>
            </DialogHeader>

            {hasForm && (
              <SchemaForm
                schema={action.input_schema}
                value={formValue}
                onChange={setFormValue}
              />
            )}

            <DialogFooter>
              <Button variant="outline" onClick={() => setOpen(false)} disabled={run.isPending}>
                Cancel
              </Button>
              <Button
                variant={action.confirm ? "destructive" : "secondary"}
                disabled={run.isPending}
                onClick={() => run.mutate(formValue)}
              >
                {run.isPending ? "Running…" : action.title}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  )
}
