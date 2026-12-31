import { useState, type ReactNode } from "react"
import { useNavigate } from "react-router-dom"
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@workspace/ui/components/alert"
import { Button } from "@workspace/ui/components/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card"
import {
  Field,
  FieldDescription,
  FieldLabel,
} from "@workspace/ui/components/field"
import { Input } from "@workspace/ui/components/input"
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from "@workspace/ui/components/item"
import { Skeleton } from "@workspace/ui/components/skeleton"

import { bots } from "@/lib/api"
import { audienceReady } from "@/lib/audience"
import { useCanWrite } from "@/lib/auth"
import { useBotSchema } from "@/lib/botSchema"
import type { BotDetailResponse, JSONSchemaObject } from "@/lib/schema"
import { withDefaults } from "@/lib/schemaDefaults"
import { plural } from "@/lib/text"
import {
  updateSchema,
  type SchemaProblem,
  type UpdateStep,
} from "@/lib/updateSchema"
import { IconPicker } from "@/components/IconPicker"
import { errorText } from "@/lib/error"
import {
  ConfirmDialog,
  CopyField,
  ErrorNotice,
  PageTitle,
} from "@/components/page"
import { SchemaForm } from "@/components/SchemaForm"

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
  /** The secret was changed in the last 24 hours. */
  rotating?: boolean
}

function SettingsCard({
  title,
  description,
  footer,
  children,
}: {
  title: string
  description?: ReactNode
  footer?: ReactNode
  children?: ReactNode
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      {children && (
        <CardContent className="flex flex-col gap-4">{children}</CardContent>
      )}
      {footer && <CardFooter fit>{footer}</CardFooter>}
    </Card>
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
  rotating = false,
}: SettingsPanelProps) {
  const queryClient = useQueryClient()
  const canWrite = useCanWrite()
  const [value, setValue] = useState<Record<string, unknown> | null>(null)
  const [formKey, setFormKey] = useState(0)
  const discard = () => {
    setValue(null)
    setFormKey((key) => key + 1)
  }

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["settings", botId],
    queryFn: () => bots.getSettings(botId),
  })

  const save = useMutation({
    mutationFn: (v: Record<string, unknown>) => bots.putSettings(botId, v),
    onSuccess: (resp) => {
      toast.success(`Settings saved (v${resp.config_version})`)
      queryClient.setQueryData(["settings", botId], resp)
      discard()
    },
    onError: (e) =>
      toast.error("Could not save settings", { description: errorText(e) }),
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
    <>
      <PageTitle title="Settings" />

      <BotProfileForm bot={bot} canWrite={canWrite} />
      <BotAddressForm bot={bot} canWrite={canWrite} />
      {canWrite && <SecretCard bot={bot} rotating={rotating} />}
      <SchemaCard bot={bot} version={schemaVersion} canWrite={canWrite} />

      {isError ? (
        <ErrorNotice
          title="Could not load the bot's settings"
          error={error}
          onRetry={() => refetch()}
        />
      ) : (
        <SettingsCard
          title="Bot settings"
          description={
            !hasSchema
              ? "The active schema of this bot declares none."
              : canWrite
                ? `The bot reads them when you save. Version ${data?.config_version ?? 0}.`
                : "You have viewer access, so these are read-only."
          }
          footer={
            hasSchema &&
            canWrite && (
              <>
                <Button
                  size="sm"
                  loading={save.isPending}
                  disabled={changed === 0 || !ready}
                  onClick={() => save.mutate(current)}
                >
                  Save settings
                </Button>
                {value !== null && (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={save.isPending}
                    onClick={discard}
                  >
                    Discard
                  </Button>
                )}
                {changed > 0 && (
                  <span className="text-[13px]/[18px] font-semibold text-warning">
                    {plural(changed, "unsaved change")}
                  </span>
                )}
              </>
            )
          }
        >
          {isLoading ? (
            <Skeleton className="h-40 w-full rounded-2xl" />
          ) : (
            hasSchema && (
              <>
                {hasSecret && (
                  <Alert>
                    <AlertDescription>
                      Secret values are write-only: they are never shown, and a
                      blank secret keeps the stored value.
                    </AlertDescription>
                  </Alert>
                )}
                <fieldset disabled={!canWrite} className="contents">
                  <SchemaForm
                    // Fields such as lists keep what is typed, so a discard or
                    // a save starts them again from the stored values.
                    key={formKey}
                    schema={settingsSchema!}
                    value={current}
                    onChange={setValue}
                    secretsSet={data?.secrets_set ?? []}
                  />
                </fieldset>
              </>
            )
          )}
        </SettingsCard>
      )}

      <Lifecycle bot={bot} canWrite={canWrite} />
    </>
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
      toast.success("Profile updated")
    },
    onError: (e) =>
      toast.error("Could not update profile", { description: errorText(e) }),
  })

  const dirty = name !== bot.name || icon !== bot.icon

  return (
    <SettingsCard
      title="Profile"
      description="How the bot looks in the panel."
      footer={
        canWrite && (
          <Button
            size="sm"
            loading={save.isPending}
            disabled={!dirty || name.trim() === ""}
            onClick={() => save.mutate()}
          >
            Save profile
          </Button>
        )
      }
    >
      <Field>
        <FieldLabel htmlFor="bot-name">Name</FieldLabel>
        <Input
          id="bot-name"
          dir="auto"
          value={name}
          disabled={!canWrite}
          onChange={(e) => setName(e.target.value)}
        />
      </Field>
      <Field>
        <FieldLabel id="bot-icon">Icon</FieldLabel>
        <IconPicker
          aria-labelledby="bot-icon"
          value={icon}
          disabled={!canWrite}
          onChange={setIcon}
        />
      </Field>
    </SettingsCard>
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
      toast.success("Address updated", {
        description: `The panel now reaches the bot at ${updated.base_url}.`,
      })
    },
    onError: (e) =>
      toast.error("Address not changed", { description: errorText(e) }),
  })

  const dirty = value.trim() !== "" && value.trim() !== current

  return (
    <SettingsCard
      title="Connection"
      description="Where the panel sends its signed requests to this bot."
      footer={
        canWrite && (
          <>
            <Button
              size="sm"
              loading={save.isPending}
              disabled={!dirty}
              onClick={() => save.mutate()}
            >
              {bot.status === "pending" ? "Save" : "Check and switch"}
            </Button>
            {draft !== null && (
              <Button
                size="sm"
                variant="ghost"
                disabled={save.isPending}
                onClick={() => setDraft(null)}
              >
                Discard
              </Button>
            )}
          </>
        )
      }
    >
      <Field>
        <FieldLabel htmlFor="bot-base-url">Base URL</FieldLabel>
        <Input
          id="bot-base-url"
          dir="ltr"
          inputMode="url"
          spellCheck={false}
          value={value}
          disabled={!canWrite || save.isPending}
          onChange={(e) => setDraft(e.target.value)}
          aria-describedby="bot-base-url-hint"
        />
        {canWrite && (
          <FieldDescription id="bot-base-url-hint">
            Moving the bot? Start it at the new address with the same id and
            secret first. The panel checks that it answers there before
            switching.
          </FieldDescription>
        )}
      </Field>
    </SettingsCard>
  )
}

// SecretCard makes a new HMAC secret (POST /admin/bots/{id}/rotate-secret). The
// panel signs with it at once, while the bot may use the one before it for
// another 24 hours. The secret stays on the page, not in a window that a stray
// click would close, because the server never shows it again.
function SecretCard({ bot, rotating }: { bot: Bot; rotating: boolean }) {
  const queryClient = useQueryClient()
  const [confirming, setConfirming] = useState(false)
  const [secret, setSecret] = useState<string | null>(null)

  const rotate = useMutation({
    mutationFn: () => bots.rotateSecret(bot.id),
    onSuccess: (r) => {
      setSecret(r.secret)
      setConfirming(false)
      queryClient.invalidateQueries({ queryKey: ["bot-workspace", bot.id] })
    },
    onError: (e) =>
      toast.error("Could not change the secret", { description: errorText(e) }),
  })

  return (
    <SettingsCard
      title="HMAC secret"
      description="The bot and the panel sign their requests to each other with it."
      footer={
        <Button
          size="sm"
          variant="secondary"
          onClick={() => setConfirming(true)}
        >
          Change secret
        </Button>
      }
    >
      {secret && (
        <>
          <Alert variant="warning">
            <AlertTitle>Give this secret to the bot now</AlertTitle>
            <AlertDescription>
              It is shown only once. Tables and actions fail until the bot runs
              with it.
            </AlertDescription>
          </Alert>
          <CopyField id="new-secret" label="New HMAC secret" value={secret} />
        </>
      )}
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`Change the secret of ${bot.name}?`}
        description={
          rotating
            ? "It was already changed in the last 24 hours. If the bot does not run with that secret yet, its events are refused as well."
            : "Tables and actions fail until the bot runs with the new secret. Its events are accepted with the old one for 24 hours."
        }
        confirmLabel="Change secret"
        pending={rotate.isPending}
        onConfirm={() => rotate.mutate()}
      />
    </SettingsCard>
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
      toast.success("Schema updated", {
        description:
          now && version && now !== version
            ? `v${version} → v${now}`
            : now && `The bot still serves v${now}.`,
      })
    },
    onError: (e) =>
      toast.error("Schema not updated", { description: errorText(e) }),
  })

  return (
    <SettingsCard
      title="Schema"
      description={
        version ? `Version ${version} is active.` : "None is active."
      }
      footer={
        canWrite && (
          <>
            <Button
              size="sm"
              variant="secondary"
              loading={update.isPending}
              disabled={blocked}
              onClick={() => update.mutate()}
            >
              Update schema
            </Button>
            <span
              className="text-[13px]/[18px] font-medium text-muted-foreground"
              aria-live="polite"
            >
              {update.isPending
                ? UPDATE_STEPS[step]
                : blocked && "Resume the bot first."}
            </span>
          </>
        )
      }
    >
      <p className="text-[15px]/5 font-medium text-pretty">
        After upgrading the bot, read its schema again so the panel shows the
        new tables, forms and actions. It goes live only if every table answers;
        otherwise the current one stays.
      </p>
      {problems.length > 0 && (
        <Alert variant="destructive">
          <AlertTitle>
            Not updated. The current schema is still in use.
          </AlertTitle>
          <AlertDescription>
            <ul className="flex flex-col gap-1">
              {problems.map((p, i) => (
                <li key={i} className="wrap-anywhere">
                  <code>{p.where}</code>: {p.message}
                </li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}
    </SettingsCard>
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
      toast.success(
        r.status === "paused" ? `${bot.name} paused` : `${bot.name} resumed`
      )
    },
    onError: (e) =>
      toast.error("Could not change status", { description: errorText(e) }),
  })

  const del = useMutation({
    mutationFn: () => bots.remove(bot.id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["bots"] })
      toast.success(`${bot.name} deleted`)
      navigate("/", { replace: true })
    },
    onError: (e) =>
      toast.error("Could not delete bot", { description: errorText(e) }),
  })

  const closeDelete = (o: boolean) => {
    setConfirmDelete(o)
    if (!o) setTyped("")
  }
  const viewerHint = !canWrite
    ? "Viewers cannot change the bot lifecycle"
    : undefined

  return (
    <>
      <ItemGroup>
        {canToggle && (
          <Item>
            <ItemContent>
              <ItemTitle>{paused ? "Resume bot" : "Pause bot"}</ItemTitle>
              <ItemDescription>
                {paused
                  ? "Resource calls and actions work again."
                  : "Stops resource calls and actions. Events from the bot are refused until you resume it."}
              </ItemDescription>
            </ItemContent>
            <ItemActions>
              <Button
                size="sm"
                variant="secondary"
                loading={setStatus.isPending}
                disabled={!canWrite}
                title={viewerHint}
                onClick={() => setStatus.mutate()}
              >
                {paused ? "Resume" : "Pause"}
              </Button>
            </ItemActions>
          </Item>
        )}
        <Item>
          <ItemContent>
            <ItemTitle>Delete bot</ItemTitle>
            <ItemDescription>
              Removes the bot, its schemas and stored credentials.
            </ItemDescription>
          </ItemContent>
          <ItemActions>
            <Button
              size="sm"
              variant="destructive"
              disabled={!canWrite}
              title={viewerHint}
              onClick={() => setConfirmDelete(true)}
            >
              Delete
            </Button>
          </ItemActions>
        </Item>
      </ItemGroup>

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={closeDelete}
        title={`Delete ${bot.name}?`}
        description="This removes the bot, its schemas and stored credentials from the workspace. Audit entries are kept. This can't be undone."
        confirmLabel="Delete bot"
        pending={del.isPending}
        disabled={typed !== bot.name}
        onConfirm={() => del.mutate()}
      >
        <Field>
          <FieldLabel htmlFor="confirm-name">
            Type “{bot.name}” to confirm
          </FieldLabel>
          <Input
            id="confirm-name"
            dir="auto"
            autoComplete="off"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
          />
        </Field>
      </ConfirmDialog>
    </>
  )
}
