import { useState, type ReactNode } from "react"
import { useNavigate } from "react-router-dom"
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import { HugeiconsIcon } from "@hugeicons/react"
import { Delete02Icon, InformationCircleIcon } from "@hugeicons/core-free-icons"

import { Field, FieldLabel } from "@workspace/ui/components/field"
import { Input } from "@workspace/ui/components/input"
import { toast } from "@workspace/ui/components/toast"

import { bots, ApiError } from "@/lib/api"
import type { BotDetailResponse, JSONSchemaObject } from "@/lib/schema"
import { audienceReady } from "@/lib/audience"
import { useCanWrite } from "@/lib/auth"
import { useBotSchema } from "@/lib/botSchema"
import { SchemaForm } from "@/components/SchemaForm"
import { withDefaults } from "@/lib/schemaDefaults"
import {
  updateSchema,
  type SchemaProblem,
  type UpdateStep,
} from "@/lib/updateSchema"
import { IconPicker } from "@/components/IconPicker"
import {
  EmptyCard,
  ErrorCard,
  PageHeader,
  SkeletonRows,
  TonButton,
  TonDialog,
} from "@/components/ton/ui"

type Bot = {
  id: string
  name: string
  icon: string
  status: string
  base_url?: string
}

interface SettingsPanelProps {
  botId: string
  bot: Bot
  settingsSchema?: JSONSchemaObject
  schemaVersion?: string
}

function errText(e: unknown) {
  return e instanceof ApiError ? e.message : "Please try again."
}

function Card({
  title,
  caption,
  children,
}: {
  title: string
  caption?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="ton-card flex flex-col gap-4 p-5">
      <div>
        <h2 className="ton-section-title">{title}</h2>
        {caption && (
          <p className="mt-0.5 text-xs text-[var(--ton-text-2)]">{caption}</p>
        )}
      </div>
      {children}
    </section>
  )
}

// SettingsPanel: profile, the schema's settings_schema as a form (pre-filled
// from the central store; saving bumps config_version and the bot pulls it),
// and lifecycle (pause/resume, delete). Secret fields never come back from the
// server, and saving is a full-object replace, so secrets must be re-entered.
export function SettingsPanel({
  botId,
  bot,
  settingsSchema,
  schemaVersion,
}: SettingsPanelProps) {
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
      toast.add({
        title: `Settings saved (v${resp.config_version})`,
        type: "success",
      })
      queryClient.setQueryData(["settings", botId], resp)
      setValue(null)
    },
    onError: (e) =>
      toast.add({
        title: "Could not save settings",
        description: errText(e),
        type: "error",
      }),
  })

  const props = settingsSchema?.properties ?? {}
  const hasSchema = Object.keys(props).length > 0
  const hasSecret = Object.values(props).some((p) => p.format === "secret")

  // Working value = local edits if any, else the stored values with each
  // never-saved field showing its declared default (what the bot assumes).
  // "Changed" is measured against that baseline, so a field filled from its
  // default is not an edit, but it is saved along with a real edit.
  const stored = (data?.values as Record<string, unknown>) ?? {}
  const baseline = withDefaults(settingsSchema, stored)
  const current = value ?? baseline
  const ready = audienceReady(
    settingsSchema,
    current,
    useBotSchema()?.schema.audience?.fields
  )
  const changed = value
    ? [...new Set([...Object.keys(value), ...Object.keys(baseline)])].filter(
        (k) => JSON.stringify(value[k]) !== JSON.stringify(baseline[k])
      ).length
    : 0

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Settings"
        subtitle={`${bot.name} · profile, schema-declared config, lifecycle`}
      />

      <BotProfileForm bot={bot} canWrite={canWrite} />

      <BotAddressForm bot={bot} canWrite={canWrite} />

      <SchemaCard bot={bot} version={schemaVersion} canWrite={canWrite} />

      <Card
        title="Bot settings"
        caption={`Declared by the schema (settings_schema) · config v${data?.config_version ?? 0} · pulled by the bot on save`}
      >
        {isLoading ? (
          <SkeletonRows rows={4} />
        ) : isError ? (
          <ErrorCard title="Could not load settings" error={error} />
        ) : !hasSchema ? (
          <EmptyCard title="No settings declared">
            This bot's active schema does not declare a settings_schema.
          </EmptyCard>
        ) : (
          <>
            {hasSecret && (
              <div className="ton-notice">
                <HugeiconsIcon icon={InformationCircleIcon} />
                <span>
                  Secret values are write-only: they are never shown, and a
                  blank secret keeps the stored value.
                </span>
              </div>
            )}

            <fieldset disabled={!canWrite} className="contents">
              <SchemaForm
                schema={settingsSchema!}
                value={current}
                onChange={setValue}
                secretsSet={data?.secrets_set ?? []}
              />
            </fieldset>

            {canWrite ? (
              <div className="flex items-center gap-2">
                <TonButton
                  loading={save.isPending}
                  tone="primary"
                  disabled={save.isPending || changed === 0 || !ready}
                  onClick={() => save.mutate(current)}
                >
                  Save settings
                </TonButton>
                {value !== null && (
                  <TonButton
                    tone="ghost"
                    onClick={() => setValue(null)}
                    disabled={save.isPending}
                  >
                    Discard
                  </TonButton>
                )}
                {changed > 0 && (
                  <span className="ml-1 flex items-center gap-1.5 text-xs text-[var(--ton-warn)]">
                    <span className="size-1.5 rounded-full bg-[var(--ton-warn)]" />
                    {changed} unsaved change{changed === 1 ? "" : "s"}
                  </span>
                )}
              </div>
            ) : (
              <p className="text-xs text-[var(--ton-text-2)]">
                You have viewer access — settings are read-only.
              </p>
            )}
          </>
        )}
      </Card>

      <Lifecycle bot={bot} canWrite={canWrite} />
    </div>
  )
}

// BotProfileForm edits the bot's display name and icon (PATCH /admin/bots/{id}).
function BotProfileForm({ bot, canWrite }: { bot: Bot; canWrite: boolean }) {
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
    onError: (e) =>
      toast.add({
        title: "Could not update profile",
        description: errText(e),
        type: "error",
      }),
  })

  const dirty = name !== bot.name || icon !== bot.icon

  return (
    <Card title="Profile" caption="Shown in the bot switcher and Fleet.">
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
      </Field>
      {canWrite && (
        <div>
          <TonButton
            loading={save.isPending}
            size="s"
            disabled={save.isPending || !dirty || name.trim() === ""}
            onClick={() => save.mutate()}
          >
            Save profile
          </TonButton>
        </div>
      )}
    </Card>
  )
}

// BotAddressForm changes where the panel reaches the bot (PUT
// /admin/bots/{id}/base-url), e.g. after moving it to another server. The
// panel saves the address only if the bot answers a signed /health there.
function BotAddressForm({ bot, canWrite }: { bot: Bot; canWrite: boolean }) {
  const queryClient = useQueryClient()
  const current = bot.base_url ?? ""
  const [draft, setDraft] = useState<string | null>(null)
  const value = draft ?? current

  const save = useMutation({
    mutationFn: () => bots.updateBaseURL(bot.id, value.trim()),
    onSuccess: (updated) => {
      setDraft(null)
      queryClient.invalidateQueries({ queryKey: ["bot-workspace", bot.id] })
      queryClient.invalidateQueries({ queryKey: ["bots"] })
      queryClient.invalidateQueries({ queryKey: ["resource", bot.id] })
      toast.add({
        title: "Address updated",
        description: `The panel now reaches the bot at ${updated.base_url}.`,
        type: "success",
      })
    },
    onError: (e) =>
      toast.add({
        title: "Address not changed",
        description: errText(e),
        type: "error",
      }),
  })

  const dirty = value.trim() !== "" && value.trim() !== current

  return (
    <Card
      title="Connection"
      caption="Where the panel sends its signed requests to this bot."
    >
      <Field>
        <FieldLabel htmlFor="bot-base-url">Base URL</FieldLabel>
        <Input
          id="bot-base-url"
          className="ton-mono"
          inputMode="url"
          spellCheck={false}
          value={value}
          disabled={!canWrite || save.isPending}
          onChange={(e) => setDraft(e.target.value)}
        />
      </Field>
      {canWrite && (
        <>
          <p className="text-xs text-[var(--ton-text-2)]">
            Moving the bot? Start it at the new address with the same id and
            secret first. The panel checks that it answers there before
            switching.
          </p>
          <div className="flex items-center gap-2">
            <TonButton
              loading={save.isPending}
              size="s"
              disabled={save.isPending || !dirty}
              onClick={() => save.mutate()}
            >
              Check and switch
            </TonButton>
            {draft !== null && (
              <TonButton
                size="s"
                tone="ghost"
                disabled={save.isPending}
                onClick={() => setDraft(null)}
              >
                Discard
              </TonButton>
            )}
          </div>
        </>
      )}
    </Card>
  )
}

const UPDATE_STEPS: Record<UpdateStep, string> = {
  fetch: "Fetching the schema from the bot…",
  test: "Testing every table against the bot…",
  activate: "Activating…",
}

// SchemaCard re-reads the schema of a bot that is already connected, after the
// bot was upgraded. The old schema stays live unless every check passes.
function SchemaCard({
  bot,
  version,
  canWrite,
}: {
  bot: Bot
  version?: string
  canWrite: boolean
}) {
  const queryClient = useQueryClient()
  const [step, setStep] = useState<UpdateStep>("fetch")
  const [problems, setProblems] = useState<SchemaProblem[]>([])
  // Activating also sets the bot active, which would silently resume it.
  const blocked = bot.status !== "active" && bot.status !== "pending"

  const update = useMutation({
    mutationFn: () => {
      setProblems([])
      return updateSchema(bots, bot.id, setStep)
    },
    onSuccess: async (found) => {
      setProblems(found)
      if (found.length > 0) return
      await queryClient.invalidateQueries({
        queryKey: ["bot-workspace", bot.id],
      })
      queryClient.invalidateQueries({ queryKey: ["bots"] })
      queryClient.invalidateQueries({ queryKey: ["settings", bot.id] })
      queryClient.invalidateQueries({ queryKey: ["resource", bot.id] })
      queryClient.invalidateQueries({ queryKey: ["resource-detail", bot.id] })
      const now = queryClient.getQueryData<BotDetailResponse>([
        "bot-workspace",
        bot.id,
      ])?.schema?.version
      toast.add({
        title: "Schema updated",
        description:
          now && version && now !== version
            ? `v${version} → v${now}`
            : now && `The bot still serves v${now}.`,
        type: "success",
      })
    },
    onError: (e) =>
      toast.add({
        title: "Schema not updated",
        description: errText(e),
        type: "error",
      }),
  })

  return (
    <Card
      title="Schema"
      caption={
        version ? `Active version: v${version}` : "No active schema yet."
      }
    >
      <p className="text-xs text-[var(--ton-text-2)]">
        After upgrading the bot, read its schema again so the panel shows the
        new tables, forms and actions. It goes live only if every table answers;
        otherwise the current one stays.
      </p>
      {problems.length > 0 && (
        <div className="ton-notice" data-tone="red" role="alert">
          <HugeiconsIcon icon={InformationCircleIcon} />
          <div className="min-w-0">
            <div className="font-semibold">
              Not updated. The current schema is still in use.
            </div>
            <ul className="mt-1 flex flex-col gap-1 text-[var(--ton-text-2)]">
              {problems.map((p, i) => (
                <li key={i} className="break-words">
                  <code className="ton-mono !text-xs text-[var(--ton-text)]">
                    {p.where}
                  </code>
                  : {p.message}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
      {canWrite && (
        <div className="flex items-center gap-3">
          <TonButton
            size="s"
            loading={update.isPending}
            disabled={update.isPending || blocked}
            onClick={() => update.mutate()}
          >
            Update schema
          </TonButton>
          <span
            className="text-xs text-[var(--ton-text-2)]"
            aria-live="polite"
          >
            {update.isPending
              ? UPDATE_STEPS[step]
              : blocked && "Resume the bot first."}
          </span>
        </div>
      )}
    </Card>
  )
}

function Lifecycle({ bot, canWrite }: { bot: Bot; canWrite: boolean }) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [typed, setTyped] = useState("")

  const paused = bot.status === "paused"
  const canToggle = bot.status === "active" || paused

  const setStatus = useMutation({
    mutationFn: () => bots.setStatus(bot.id, paused ? "active" : "paused"),
    onSuccess: (r) => {
      queryClient.invalidateQueries({ queryKey: ["bot-workspace", bot.id] })
      queryClient.invalidateQueries({ queryKey: ["bots"] })
      toast.add({
        title:
          r.status === "paused" ? `${bot.name} paused` : `${bot.name} resumed`,
        type: "success",
      })
    },
    onError: (e) =>
      toast.add({
        title: "Could not change status",
        description: errText(e),
        type: "error",
      }),
  })

  const del = useMutation({
    mutationFn: () => bots.remove(bot.id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["bots"] })
      toast.add({ title: `${bot.name} deleted`, type: "success" })
      navigate("/", { replace: true })
    },
    onError: (e) =>
      toast.add({
        title: "Could not delete bot",
        description: errText(e),
        type: "error",
      }),
  })

  const closeDelete = (o: boolean) => {
    setConfirmDelete(o)
    if (!o) setTyped("")
  }
  const viewerHint = !canWrite
    ? "Viewers cannot change the bot lifecycle"
    : undefined

  return (
    <Card title="Lifecycle">
      <div className="flex flex-col">
        {canToggle && (
          <div className="flex items-center gap-4 border-b border-[var(--ton-divider)] pb-4">
            <div className="min-w-0 flex-1">
              <div className="text-[15px] font-medium">
                {paused ? "Resume bot" : "Pause bot"}
              </div>
              <div className="text-xs text-[var(--ton-text-2)]">
                {paused
                  ? "Re-enables resource calls and actions."
                  : "Stops resource calls and actions; events are still accepted. Resume anytime."}
              </div>
            </div>
            <TonButton
              size="s"
              disabled={!canWrite || setStatus.isPending}
              title={viewerHint}
              onClick={() => setStatus.mutate()}
            >
              {paused ? "Resume" : "Pause"}
            </TonButton>
          </div>
        )}
        <div
          className={
            canToggle
              ? "flex items-center gap-4 pt-4"
              : "flex items-center gap-4"
          }
        >
          <div className="min-w-0 flex-1">
            <div className="text-[15px] font-medium text-[var(--ton-down)]">
              Delete bot
            </div>
            <div className="text-xs text-[var(--ton-text-2)]">
              Removes the bot, its schemas and stored credentials. Cannot be
              undone.
            </div>
          </div>
          <TonButton
            size="s"
            tone="danger"
            icon={Delete02Icon}
            disabled={!canWrite}
            title={viewerHint}
            onClick={() => setConfirmDelete(true)}
          >
            Delete bot
          </TonButton>
        </div>
      </div>

      <TonDialog
        open={confirmDelete}
        onOpenChange={closeDelete}
        icon={Delete02Icon}
        tone="red"
        title={`Delete ${bot.name}?`}
        description="This removes the bot, its schemas and stored credentials from the workspace. Audit entries are kept. This can't be undone."
        footer={
          <>
            <TonButton
              tone="ghost"
              onClick={() => closeDelete(false)}
              disabled={del.isPending}
            >
              Cancel
            </TonButton>
            <TonButton
              loading={del.isPending}
              tone="danger"
              icon={Delete02Icon}
              disabled={del.isPending || typed !== bot.name}
              onClick={() => del.mutate()}
            >
              Delete bot
            </TonButton>
          </>
        }
      >
        <div className="flex flex-col gap-2 rounded-2xl bg-[var(--ton-hover)] p-3.5">
          <label
            htmlFor="confirm-name"
            className="text-xs text-[var(--ton-text-2)]"
          >
            Type{" "}
            <span className="ton-mono text-[var(--ton-text)]">{bot.name}</span>{" "}
            to confirm
          </label>
          <Input
            id="confirm-name"
            autoComplete="off"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            className="!bg-[var(--ton-card)]"
          />
        </div>
      </TonDialog>
    </Card>
  )
}
