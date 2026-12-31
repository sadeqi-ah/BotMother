import { useMemo, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

import { Button } from "@workspace/ui/components/button"
import { Skeleton } from "@workspace/ui/components/skeleton"

import { bots } from "@/lib/api"
import { useIdempotencyKey } from "@/lib/idempotency"
import { audienceReady } from "@/lib/audience"
import { useBotSchema } from "@/lib/botSchema"
import { getDottedValue } from "@/lib/renderers"
import type { JSONSchemaObject, SchemaResource } from "@/lib/schema"
import { changedFields, rowFormValues } from "@/lib/schemaDefaults"
import { SchemaForm } from "@/components/SchemaForm"
import { errorText } from "@/lib/error"
import { FormDialog } from "@/components/page"

interface EditRowDialogProps {
  botId: string
  resource: SchemaResource
  // The row being edited, or null when closed. `row` is what the list
  // already holds; the declared detail endpoint (if any) is preferred for
  // seeding because list rows are often trimmed.
  target: { rowId: string; row: unknown } | null
  onClose: () => void
  onSaved: () => void
}

// EditRowDialog renders a resource's update form (declared, or the row's own) seeded with the
// row's current values and PATCHes only the fields the operator changed.
export function EditRowDialog({
  botId,
  resource,
  target,
  onClose,
  onSaved,
}: EditRowDialogProps) {
  const open = target !== null
  const detail = useQuery({
    queryKey: ["resource-detail", botId, resource.id, target?.rowId],
    queryFn: () => bots.getResourceDetail(botId, resource.id, target!.rowId),
    enabled: open && !!resource.detail,
  })

  // Wait for the detail fetch before seeding, so the form doesn't swap
  // values under the operator's cursor. On a detail error, use the list row.
  const seedReady = open && (!resource.detail || !detail.isLoading)
  const seed = resource.detail && detail.data ? detail.data : target?.row
  const formPath = resource.update?.input_schema_path
  const schema = formPath
    ? (getDottedValue(seed, formPath) as JSONSchemaObject | undefined)
    : resource.update?.input_schema
  const initial = useMemo(
    () => (seedReady ? rowFormValues(schema, seed) : {}),
    [seedReady, schema, seed]
  )

  // Edits are kept as an overlay on the seed and dropped whenever another
  // row is opened (state reset during render, no effect round-trip).
  const [value, setValue] = useState<Record<string, unknown> | null>(null)
  const [valueFor, setValueFor] = useState(target?.rowId)
  if (valueFor !== target?.rowId) {
    setValueFor(target?.rowId)
    setValue(null)
  }
  const current = value ?? initial
  const patch = changedFields(initial, current, schema)
  const dirty = Object.keys(patch).length > 0
  const fields = useBotSchema()?.schema.audience?.fields
  const ready = audienceReady(schema, current, fields)

  const queryClient = useQueryClient()
  const idem = useIdempotencyKey()
  const save = useMutation({
    mutationFn: ({
      rowId,
      body,
    }: {
      rowId: string
      body: Record<string, unknown>
    }) => bots.updateRow(botId, resource.id, rowId, body, idem.keyFor(body)),
    onSuccess: (_, { rowId }) => {
      toast.success(`${resource.title}: ${rowId} updated`)
      idem.reset()
      setValue(null)
      queryClient.invalidateQueries({
        queryKey: ["resource", botId, resource.id],
      })
      queryClient.invalidateQueries({
        queryKey: ["resource-detail", botId, resource.id, rowId],
      })
      onSaved()
    },
    onError: (e) => {
      toast.error("Could not update the record", { description: errorText(e) })
    },
  })

  const close = () => {
    setValue(null)
    onClose()
  }

  return (
    <FormDialog
      open={open}
      onOpenChange={(o) => !o && close()}
      title={`${resource.update?.label || "Edit"} · ${target?.rowId ?? ""}`}
      description={`A record of ${resource.title}. Only the fields you change are sent.`}
      footer={
        <Button
          loading={save.isPending}
          disabled={!dirty || !ready}
          title={dirty ? undefined : "Nothing changed yet"}
          onClick={() =>
            target && save.mutate({ rowId: target.rowId, body: patch })
          }
        >
          Save changes
        </Button>
      }
    >
      {seedReady ? (
        <SchemaForm
          // Fields such as lists keep what is typed, so each row gets its own.
          key={target?.rowId}
          schema={schema}
          value={current}
          onChange={setValue}
          nullOnClear
        />
      ) : (
        <div className="flex flex-col gap-4" aria-busy>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-12 w-full rounded-full" />
          ))}
        </div>
      )}
    </FormDialog>
  )
}
