import { useState } from "react"
import { useNavigate } from "react-router-dom"
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import { HugeiconsIcon } from "@hugeicons/react"
import { Delete02Icon } from "@hugeicons/core-free-icons"

import { Button } from "@workspace/ui/components/button"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { Alert, AlertTitle, AlertDescription } from "@workspace/ui/components/alert"
import { Separator } from "@workspace/ui/components/separator"
import { Field, FieldLabel, FieldDescription } from "@workspace/ui/components/field"
import { Input } from "@workspace/ui/components/input"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogClose,
} from "@workspace/ui/components/dialog"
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
import { IconPicker } from "@/components/IconPicker"

interface SettingsPanelProps {
  botId: string
  bot: { id: string; name: string; icon: string; status: string }
  settingsSchema?: JSONSchemaObject
}

// SettingsPanel renders the schema's settings_schema as a form, pre-filled from
// the central store. Saving PUTs to the panel (bumping config_version); the bot
// pulls the new config itself. Secret fields never come back from the server, so
// a blank secret input means "leave unchanged" from the operator's view — but
// since the panel does full-object replace, we warn that secrets must be re-entered.
export function SettingsPanel({ botId, bot, settingsSchema }: SettingsPanelProps) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const canWrite = useCanWrite()
  const [value, setValue] = useState<Record<string, unknown> | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)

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

  const del = useMutation({
    mutationFn: () => bots.remove(botId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["bots"] })
      toast.add({ title: `${bot.name} deleted`, type: "success" })
      navigate("/", { replace: true })
    },
    onError: (e) => {
      toast.add({
        title: "Could not delete bot",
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

  // Working value = local edits if any, else the stored values.
  const current = value ?? (data?.values as Record<string, unknown>) ?? {}
  const hasSecret = hasSchema &&
    Object.values(settingsSchema!.properties!).some((p) => p.format === "secret")

  return (
    <div className="flex max-w-xl flex-col gap-8">
      <BotProfileForm bot={bot} canWrite={canWrite} />

      <Separator />

      <section className="flex flex-col gap-4">
        <div>
          <h3 className="text-sm font-semibold">Bot settings</h3>
          <p className="text-xs text-muted-foreground">
            Config version: {data?.config_version ?? 0}
          </p>
        </div>

        {!hasSchema ? (
          <Empty className="py-8 border border-dashed border-border rounded-lg">
            <EmptyHeader>
              <EmptyTitle>No settings declared</EmptyTitle>
              <EmptyDescription>
                This bot's active schema does not declare a settings_schema.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <>
            {hasSecret && (
              <Alert>
                <AlertTitle>Secret fields</AlertTitle>
                <AlertDescription>
                  Secret values are never shown here. Saving replaces the full config, so
                  re-enter any secret you want to keep.
                </AlertDescription>
              </Alert>
            )}

            <SchemaForm schema={settingsSchema!} value={current} onChange={setValue} />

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
          </>
        )}
      </section>

      <Separator />

      {/* Danger zone: destructive bot deletion lives here (not the top bar). */}
      <section className="flex flex-col gap-3 rounded-lg border border-destructive/40 p-4">
        <div>
          <h3 className="text-sm font-semibold text-destructive">Danger zone</h3>
          <p className="text-xs text-muted-foreground">
            Permanently remove this bot, its schemas, and its stored credentials.
            This action cannot be undone.
          </p>
        </div>
        <div>
          <Button
            variant="destructive"
            size="sm"
            disabled={!canWrite}
            title={!canWrite ? "Viewers cannot delete bots" : undefined}
            onClick={() => setConfirmDelete(true)}
          >
            <HugeiconsIcon icon={Delete02Icon} data-icon="inline-start" />
            Delete bot
          </Button>
        </div>
      </section>

      <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete {bot.name}?</DialogTitle>
            <DialogDescription>
              This permanently removes the bot, its schemas, and its stored
              credentials. This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
            <Button
              variant="destructive"
              disabled={del.isPending}
              onClick={() => del.mutate()}
            >
              {del.isPending ? "Deleting…" : "Delete bot"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

// BotProfileForm edits the bot's display name and icon (PATCH /admin/bots/{id}).
function BotProfileForm({
  bot,
  canWrite,
}: {
  bot: { id: string; name: string; icon: string; status: string }
  canWrite: boolean
}) {
  const queryClient = useQueryClient()
  const [name, setName] = useState(bot.name)
  const [icon, setIcon] = useState(bot.icon)

  const save = useMutation({
    mutationFn: () => bots.updateProfile(bot.id, { name, icon }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["bot-workspace", bot.id] })
      queryClient.invalidateQueries({ queryKey: ["bots"] })
      toast.add({ title: "Profile updated", type: "success" })
    },
    onError: (e) => {
      toast.add({
        title: "Could not update profile",
        description: e instanceof ApiError ? e.message : "Please try again.",
        type: "error",
      })
    },
  })

  const dirty = name !== bot.name || icon !== bot.icon

  return (
    <section className="flex flex-col gap-4">
      <div>
        <h3 className="text-sm font-semibold">Profile</h3>
        <p className="text-xs text-muted-foreground">Display name and icon.</p>
      </div>
      <Field>
        <FieldLabel htmlFor="bot-name">Name</FieldLabel>
        <Input
          id="bot-name"
          value={name}
          disabled={!canWrite}
          onChange={(e) => setName(e.target.value)}
        />
      </Field>
      <Field>
        <FieldLabel>Icon</FieldLabel>
        <IconPicker value={icon} onChange={canWrite ? setIcon : () => {}} />
        <FieldDescription>
          Uploading a custom logo is coming later; for now pick a built-in icon.
        </FieldDescription>
      </Field>
      {canWrite && (
        <div>
          <Button
            variant="secondary"
            size="sm"
            disabled={save.isPending || !dirty || name.trim() === ""}
            onClick={() => save.mutate()}
          >
            {save.isPending ? "Saving…" : "Save profile"}
          </Button>
        </div>
      )}
    </section>
  )
}
