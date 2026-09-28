import { useState } from "react"
import { useNavigate } from "react-router-dom"
import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { z } from "zod"
import { useQueryClient } from "@tanstack/react-query"
import { HugeiconsIcon } from "@hugeicons/react"
import {
  CheckmarkCircle02Icon,
  Alert02Icon,
  Copy01Icon,
  ArrowLeft02Icon,
} from "@hugeicons/core-free-icons"

import { Button } from "@workspace/ui/components/button"
import { Field, FieldLabel, FieldDescription } from "@workspace/ui/components/field"
import { Input } from "@workspace/ui/components/input"
import { Spinner } from "@workspace/ui/components/spinner"
import { Badge } from "@workspace/ui/components/badge"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@workspace/ui/components/alert"
import { Separator } from "@workspace/ui/components/separator"
import { toast } from "@workspace/ui/components/toast"
import { cn } from "@workspace/ui/lib/utils"

import { IconPicker } from "@/components/IconPicker"
import { BOT_ICON_CHOICES } from "@/lib/bot-icons"

import {
  bots,
  ApiError,
  type RegisteredBot,
  type StagedSchema,
  type ConnectionResult,
  type DryRunResult,
} from "@/lib/api"

// The wizard walks an operator from "no bot" to "active bot", enforcing the
// contract order the backend requires: register -> connect -> import+validate
// -> dry-run (mandatory) -> activate. Each step reflects real backend state; no
// step can be skipped (activation is refused server-side without a dry-run).

const STEPS = ["Register", "Connect", "Import", "Dry run", "Activate"] as const
type StepIndex = 0 | 1 | 2 | 3 | 4

const registerSchema = z.object({
  name: z.string().min(1, "Name is required."),
  base_url: z.string().url("Enter a valid URL (https://…)."),
})
type RegisterValues = z.infer<typeof registerSchema>

export function ConnectBotPage() {
  const navigate = useNavigate()
  return (
    <div className="mx-auto flex min-h-svh max-w-2xl flex-col gap-6 p-6">
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="sm" onClick={() => navigate(-1)}>
          <HugeiconsIcon icon={ArrowLeft02Icon} data-icon="inline-start" />
          Back
        </Button>
      </div>
      <div>
        <h1 className="text-lg font-semibold">Connect a bot</h1>
        <p className="text-sm text-muted-foreground">
          Register a bot, verify it, import its schema, then activate.
        </p>
      </div>
      <Separator />
      <WizardBody onDone={(botId) => navigate(botId ? `/bots/${botId}` : "/")} />
    </div>
  )
}

function WizardBody({ onDone }: { onDone: (botId?: string) => void }) {
  const qc = useQueryClient()
  const [step, setStep] = useState<StepIndex>(0)
  const [bot, setBot] = useState<RegisteredBot | null>(null)
  const [staged, setStaged] = useState<StagedSchema | null>(null)

  function refreshList() {
    qc.invalidateQueries({ queryKey: ["bots"] })
  }

  return (
    <>
      <Stepper current={step} />
      <Separator />

      {/* key forces the step-swap animation to replay on each transition */}
      <div key={step} className="t-step">
        {step === 0 && (
          <RegisterStep
            onNext={(b) => {
              setBot(b)
              refreshList()
              setStep(1)
            }}
          />
        )}
        {step === 1 && bot && (
          <ConnectStep bot={bot} onNext={() => setStep(2)} />
        )}
        {step === 2 && bot && (
          <ImportStep
            bot={bot}
            onNext={(s) => {
              setStaged(s)
              setStep(3)
            }}
          />
        )}
        {step === 3 && bot && staged && (
          <DryRunStep bot={bot} staged={staged} onNext={() => setStep(4)} />
        )}
        {step === 4 && bot && staged && (
          <ActivateStep
            bot={bot}
            staged={staged}
            onDone={() => {
              refreshList()
              onDone(bot.id)
            }}
          />
        )}
      </div>
    </>
  )
}

// ---- stepper -------------------------------------------------------------

function Stepper({ current }: { current: number }) {
  return (
    <div className="flex items-center gap-2" aria-label="Progress">
      {STEPS.map((label, i) => (
        <div key={label} className="flex flex-1 flex-col items-center gap-1.5">
          <span
            className={cn(
              "t-dot size-2.5 rounded-full",
              i < current && "bg-primary",
              i === current && "is-active bg-primary",
              i > current && "bg-muted"
            )}
          />
          <span
            className={cn(
              "text-xs",
              i === current ? "text-foreground" : "text-muted-foreground"
            )}
          >
            {label}
          </span>
        </div>
      ))}
    </div>
  )
}

// ---- step 0: register ----------------------------------------------------

function RegisterStep({ onNext }: { onNext: (b: RegisteredBot) => void }) {
  const [pending, setPending] = useState(false)
  const [icon, setIcon] = useState<string>(BOT_ICON_CHOICES[0])
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<RegisterValues>({ resolver: zodResolver(registerSchema) })

  const submit = async (v: RegisterValues) => {
    setPending(true)
    try {
      const b = await bots.register({ ...v, schema_source: "remote", icon })
      onNext(b)
    } catch (e) {
      toast.add({
        title: "Could not register",
        description: e instanceof ApiError ? e.message : "Unexpected error.",
        type: "error",
      })
    } finally {
      setPending(false)
    }
  }

  return (
    <form onSubmit={handleSubmit(submit)} className="flex flex-col gap-4">
      <Field data-invalid={!!errors.name || undefined}>
        <FieldLabel htmlFor="name">Name</FieldLabel>
        <Input id="name" aria-invalid={!!errors.name || undefined} {...register("name")} />
        {errors.name && (
          <p className="text-destructive text-sm">{errors.name.message}</p>
        )}
      </Field>
      <Field data-invalid={!!errors.base_url || undefined}>
        <FieldLabel htmlFor="base_url">Base URL</FieldLabel>
        <Input
          id="base_url"
          placeholder="https://bot.example.com"
          aria-invalid={!!errors.base_url || undefined}
          {...register("base_url")}
        />
        <FieldDescription>Where BotMother reaches the bot's contract endpoints.</FieldDescription>
        {errors.base_url && (
          <p className="text-destructive text-sm">{errors.base_url.message}</p>
        )}
      </Field>
      <Field>
        <FieldLabel>Icon</FieldLabel>
        <IconPicker value={icon} onChange={setIcon} />
        <FieldDescription>Shown in the sidebar and bot switcher.</FieldDescription>
      </Field>
      <Button type="submit" disabled={pending}>
        {pending && <Spinner data-icon="inline-start" />}
        Register &amp; mint secret
      </Button>
    </form>
  )
}

// ---- step 1: connect (show secret + health probe) ------------------------

function ConnectStep({ bot, onNext }: { bot: RegisteredBot; onNext: () => void }) {
  const [result, setResult] = useState<ConnectionResult | null>(null)
  const [pending, setPending] = useState(false)

  const test = async () => {
    setPending(true)
    try {
      setResult(await bots.testConnection(bot.id))
    } catch (e) {
      toast.add({
        title: "Test failed",
        description: e instanceof ApiError ? e.message : "Unexpected error.",
        type: "error",
      })
    } finally {
      setPending(false)
    }
  }

  const copy = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value)
      toast.add({ title: `${label} copied`, type: "success" })
    } catch {
      toast.add({ title: `Could not copy ${label.toLowerCase()}`, type: "error" })
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <Alert>
        <HugeiconsIcon icon={Alert02Icon} />
        <AlertTitle>Save this secret now</AlertTitle>
        <AlertDescription>
          It is shown only once. Configure it as the bot's shared HMAC secret.
        </AlertDescription>
      </Alert>

      <div className="min-w-0 space-y-3">
        <div>
          <p className="mb-1 text-xs font-medium">Bot ID</p>
          <div className="flex min-w-0 items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded-md border border-border bg-muted px-3 py-2 font-mono text-xs" title={bot.id}>
              {bot.id}
            </code>
            <Button variant="outline" size="icon" onClick={() => void copy(bot.id, "Bot ID")} aria-label="Copy Bot ID">
              <HugeiconsIcon icon={Copy01Icon} />
            </Button>
          </div>
        </div>
        <div>
          <p className="mb-1 text-xs font-medium">HMAC secret</p>
          <div className="flex min-w-0 items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded-md border border-border bg-muted px-3 py-2 font-mono text-xs">
              {bot.secret}
            </code>
            <Button variant="outline" size="icon" onClick={() => void copy(bot.secret, "Secret")} aria-label="Copy secret">
              <HugeiconsIcon icon={Copy01Icon} />
            </Button>
          </div>
        </div>
      </div>

      <Separator />

      <div className="flex items-center justify-between">
        <span className="text-sm text-muted-foreground">
          Verify BotMother can reach the bot.
        </span>
        <Button variant="outline" size="sm" onClick={test} disabled={pending}>
          {pending && <Spinner data-icon="inline-start" />}
          Test connection
        </Button>
      </div>

      {result && (
        <div className="t-pop">
          {result.reachable ? (
            <Alert>
              <HugeiconsIcon icon={CheckmarkCircle02Icon} />
              <AlertTitle>Reachable</AlertTitle>
              <AlertDescription>The bot responded to a signed health check.</AlertDescription>
            </Alert>
          ) : (
            <Alert variant="destructive">
              <HugeiconsIcon icon={Alert02Icon} />
              <AlertTitle>Unreachable</AlertTitle>
              <AlertDescription>{result.error ?? "No response from the bot."}</AlertDescription>
            </Alert>
          )}
        </div>
      )}

      <Button onClick={onNext} disabled={!result?.reachable}>
        Continue to import
      </Button>
    </div>
  )
}

// ---- step 2: import + validate ------------------------------------------

function ImportStep({ bot, onNext }: { bot: RegisteredBot; onNext: (s: StagedSchema) => void }) {
  const [staged, setStaged] = useState<StagedSchema | null>(null)
  const [pending, setPending] = useState(false)

  const fetchSchema = async () => {
    setPending(true)
    try {
      setStaged(await bots.stageSchema(bot.id))
    } catch (e) {
      toast.add({
        title: "Import failed",
        description: e instanceof ApiError ? e.message : "Unexpected error.",
        type: "error",
      })
    } finally {
      setPending(false)
    }
  }

  const errors = staged?.validation.errors ?? []
  const warnings = staged?.validation.warnings ?? []

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <span className="text-sm text-muted-foreground">
          Fetch the schema from the bot and validate its structure.
        </span>
        <Button variant="outline" size="sm" onClick={fetchSchema} disabled={pending}>
          {pending && <Spinner data-icon="inline-start" />}
          Fetch schema
        </Button>
      </div>

      {staged && (
        <div className="t-pop flex flex-col gap-3">
          <div className="flex items-center gap-2">
            {staged.valid ? (
              <Badge variant="secondary">
                <HugeiconsIcon icon={CheckmarkCircle02Icon} data-icon="inline-start" />
                Valid
              </Badge>
            ) : (
              <Badge variant="destructive">{errors.length} error(s)</Badge>
            )}
            {warnings.length > 0 && (
              <Badge variant="outline">{warnings.length} warning(s)</Badge>
            )}
            <span className="text-muted-foreground text-xs">
              schema v{staged.version} · {staged.hash.slice(0, 12)}…
            </span>
          </div>

          {errors.length > 0 && (
            <Alert variant="destructive">
              <HugeiconsIcon icon={Alert02Icon} />
              <AlertTitle>Structural errors</AlertTitle>
              <AlertDescription>
                <ul className="flex flex-col gap-1">
                  {errors.map((e) => (
                    <li key={e.pointer}>
                      <code className="font-mono text-xs">{e.pointer}</code> — {e.message}
                    </li>
                  ))}
                </ul>
              </AlertDescription>
            </Alert>
          )}
        </div>
      )}

      <Button onClick={() => staged && onNext(staged)} disabled={!staged?.valid}>
        Continue to dry run
      </Button>
    </div>
  )
}

// ---- step 3: dry run (mandatory) ----------------------------------------

function DryRunStep({
  bot,
  staged,
  onNext,
}: {
  bot: RegisteredBot
  staged: StagedSchema
  onNext: () => void
}) {
  const [result, setResult] = useState<DryRunResult | null>(null)
  const [pending, setPending] = useState(false)

  const run = async () => {
    setPending(true)
    try {
      setResult(await bots.dryRun(bot.id, staged.schema_id))
    } catch (e) {
      toast.add({
        title: "Dry run failed",
        description: e instanceof ApiError ? e.message : "Unexpected error.",
        type: "error",
      })
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        A dry run probes every resource against the live bot. It is required
        before activation.
      </p>

      <Button variant="outline" onClick={run} disabled={pending}>
        {pending && <Spinner data-icon="inline-start" />}
        Run dry run
      </Button>

      {result && (
        <div className="flex flex-col gap-2">
          {result.resources.map((r) => (
            <div
              key={r.id}
              className="t-pop flex items-center justify-between rounded-md border border-border p-3"
            >
              <span className="font-medium">{r.id}</span>
              {r.rows_ok ? (
                <Badge variant="secondary">
                  <HugeiconsIcon icon={CheckmarkCircle02Icon} data-icon="inline-start" />
                  {r.row_count} rows
                </Badge>
              ) : (
                <Badge variant="destructive">{r.error ?? "failed"}</Badge>
              )}
            </div>
          ))}
        </div>
      )}

      <Button onClick={onNext} disabled={!result?.ok}>
        Continue to activate
      </Button>
    </div>
  )
}

// ---- step 4: activate ----------------------------------------------------

function ActivateStep({
  bot,
  staged,
  onDone,
}: {
  bot: RegisteredBot
  staged: StagedSchema
  onDone: () => void
}) {
  const [pending, setPending] = useState(false)

  const activate = async () => {
    setPending(true)
    try {
      await bots.activate(bot.id, staged.schema_id)
      toast.add({ title: `${bot.name} is now active`, type: "success" })
      onDone()
    } catch (e) {
      toast.add({
        title: "Activation failed",
        description: e instanceof ApiError ? e.message : "Unexpected error.",
        type: "error",
      })
      setPending(false)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <Alert>
        <HugeiconsIcon icon={CheckmarkCircle02Icon} />
        <AlertTitle>Ready to activate</AlertTitle>
        <AlertDescription>
          The schema passed validation and a dry run. Activating makes it the
          bot's live schema.
        </AlertDescription>
      </Alert>
      <Button onClick={activate} disabled={pending}>
        {pending && <Spinner data-icon="inline-start" />}
        Activate {bot.name}
      </Button>
    </div>
  )
}
