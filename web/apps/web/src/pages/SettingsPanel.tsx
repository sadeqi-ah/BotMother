import { useState } from "react"
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"

import { Button } from "@workspace/ui/components/button"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { Alert, AlertTitle, AlertDescription } from "@workspace/ui/components/alert"
import {
  Empty,
  EmptyHeader,
  EmptyTitle,
  EmptyDescription,
} from "@workspace/ui/components/empty"
import { toast } from "@workspace/ui/components/toast"

import { bots, ApiError } from "@/lib/api"
import type { JSONSchemaObject } from "@/lib/schema"
import { useCanWrite } from "@/lib/auth"
import { SchemaForm } from "@/components/SchemaForm"

interface SettingsPanelProps {
  botId: string
  settingsSchema?: JSONSchemaObject
}

// SettingsPanel renders the schema's settings_schema as a form, pre-filled from
// the central store. Saving PUTs to the panel (bumping config_version); the bot
// pulls the new config itself. Secret fields never come back from the server, so
// a blank secret input means "leave unchanged" from the operator's view — but
// since the panel does full-object replace, we warn that secrets must be re-entered.
export function SettingsPanel({ botId, settingsSchema }: SettingsPanelProps) {
  const queryClient = useQueryClient()
  const canWrite = useCanWrite()
  const [value, setValue] = useState<Record<string, unknown> | null>(null)

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["settings", botId],
    queryFn: () => bots.getSettings(botId),
  })

  const save = useMutation({
    mutationFn: (v: Record<string, unknown>) => bots.putSettings(botId, v),
    onSuccess: (resp) => {
      toast.add({ title: `Settings saved (v${resp.config_version})`, type: "success" })
      queryClient.setQueryData(["settings", botId], resp)
      setValue(null)
    },
    onError: (e) => {
      toast.add({
        title: "Could not save settings",
        description: e instanceof ApiError ? e.message : "Please try again.",
        type: "error",
      })
    },
  })

  if (isLoading) {
    return (
      <div className="flex flex-col gap-3">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-1/2" />
      </div>
    )
  }

  if (isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Could not load settings</AlertTitle>
        <AlertDescription>
          {error instanceof ApiError ? error.message : "Please try again."}
        </AlertDescription>
      </Alert>
    )
  }

  const hasSchema = !!settingsSchema?.properties &&
    Object.keys(settingsSchema.properties).length > 0

  if (!hasSchema) {
    return (
      <Empty className="py-12 border border-dashed border-border rounded-lg">
        <EmptyHeader>
          <EmptyTitle>No settings declared</EmptyTitle>
          <EmptyDescription>
            This bot's active schema does not declare a settings_schema.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }

  // Working value = local edits if any, else the stored values.
  const current = value ?? (data?.values as Record<string, unknown>) ?? {}
  const hasSecret = Object.values(settingsSchema!.properties!).some((p) => p.format === "secret")

  return (
    <div className="flex max-w-xl flex-col gap-4">
      <div className="flex items-center justify-between">
        <span className="text-xs text-muted-foreground">
          Config version: {data?.config_version ?? 0}
        </span>
      </div>

      {hasSecret && (
        <Alert>
          <AlertTitle>Secret fields</AlertTitle>
          <AlertDescription>
            Secret values are never shown here. Saving replaces the full config, so
            re-enter any secret you want to keep.
          </AlertDescription>
        </Alert>
      )}

      <SchemaForm schema={settingsSchema} value={current} onChange={setValue} />

      {canWrite ? (
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            disabled={save.isPending || value === null}
            onClick={() => save.mutate(current)}
          >
            {save.isPending ? "Saving…" : "Save settings"}
          </Button>
          {value !== null && (
            <Button variant="ghost" onClick={() => setValue(null)} disabled={save.isPending}>
              Discard
            </Button>
          )}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          You have viewer access — settings are read-only.
        </p>
      )}
    </div>
  )
}
