import { Button } from "@workspace/ui/components/button"

import { hasForm, type ActionTarget } from "@/lib/actionTarget"
import { ConfirmDialog, FormDialog } from "@/components/page"
import { SchemaForm } from "./SchemaForm"

/** Asks for the input of an action, or whether to run it. */
export function ActionDialog({
  target: { action, rowId, bulkIds },
  open,
  onOpenChange,
  value,
  onChange,
  pending,
  disabled,
  onRun,
}: {
  target: ActionTarget
  open: boolean
  onOpenChange: (open: boolean) => void
  value: Record<string, unknown>
  onChange: (value: Record<string, unknown>) => void
  pending: boolean
  disabled: boolean
  onRun: () => void
}) {
  const about = bulkIds
    ? ` · ${bulkIds.length} selected`
    : rowId
      ? ` · ${rowId}`
      : ""
  const warning =
    "This runs on the bot and can't be undone. The result is logged to Audit."

  if (!hasForm(action))
    return (
      <ConfirmDialog
        open={open}
        onOpenChange={onOpenChange}
        title={`${action.title}${about}?`}
        description={warning}
        confirmLabel={action.title}
        pending={pending}
        onConfirm={onRun}
      />
    )
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={`${action.title}${about}`}
      description={
        action.confirm
          ? warning
          : "Runs on the bot. The result is logged to Audit."
      }
      footer={
        <Button
          loading={pending}
          variant={action.confirm ? "destructive" : "default"}
          disabled={disabled}
          onClick={onRun}
        >
          {action.title}
        </Button>
      }
    >
      <SchemaForm
        schema={action.input_schema}
        value={value}
        onChange={onChange}
      />
    </FormDialog>
  )
}
