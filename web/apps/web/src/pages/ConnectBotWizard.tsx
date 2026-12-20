import { useState } from "react"
import { useNavigate } from "react-router-dom"
import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { z } from "zod"
import { useQueryClient } from "@tanstack/react-query"
import { HugeiconsIcon } from "@hugeicons/react"
import {
  Alert02Icon,
  ArrowLeft01Icon,
  CheckmarkCircle02Icon,
  Copy01Icon,
  Tick02Icon,
} from "@hugeicons/core-free-icons"

import { Field, FieldLabel, FieldDescription } from "@workspace/ui/components/field"
import { Input } from "@workspace/ui/components/input"
import { Spinner } from "@workspace/ui/components/spinner"
import { toast } from "@workspace/ui/components/toast"

import { IconPicker } from "@/components/IconPicker"
import { Tag, TonButton } from "@/components/ton/ui"
import { useTonBody } from "@/components/ton/useTonBody"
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

const STEP_COPY: Record<StepIndex, [string, string]> = {
  0: ["Register the bot", "Name it and tell BotMother where its contract endpoints live."],
  1: ["Connect", "Give the bot its shared secret, then check BotMother can reach it."],
  2: ["Import schema", "Fetch the schema from the bot and validate its structure."],
  3: ["Dry run", "Probe every resource against the live bot. Required before activation."],
  4: ["Activate", "Make the validated schema the bot's live schema."],
}

export function ConnectBotPage() {
  useTonBody()
  const navigate = useNavigate()
  return (
    <div className="ton dark min-h-svh">
      <div className="mx-auto flex max-w-[600px] flex-col gap-4 p-4 lg:py-10">
        <header className="flex items-center gap-3 px-1">
          <button type="button" className="ton-iconbtn !size-10" onClick={() => navigate(-1)} aria-label="Back">
            <HugeiconsIcon icon={ArrowLeft01Icon} />
          </button>
          <div className="min-w-0">
            <h1 className="ton-title">Connect a bot</h1>
            <p className="ton-subtitle">Register, verify, import its schema, dry run, then activate.</p>
          </div>
        </header>
        <WizardBody onDone={(botId) => navigate(botId ? `/bots/${botId}` : "/")} />
      </div>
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

  const [title, blurb] = STEP_COPY[step]
  return (
    <>
      <section className="ton-card px-3 py-5">
        <Stepper current={step} />
      </section>

      {/* key forces the step-swap animation to replay on each transition */}
      <section key={step} className="t-step ton-card flex flex-col gap-5 p-5 sm:p-6">
        <div>
          <h2 className="text-[17px] font-semibold">{title}</h2>
          <p className="mt-0.5 text-sm text-[var(--ton-text-2)]">{blurb}</p>
        </div>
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
      </section>
    </>
  )
}

// ---- stepper -------------------------------------------------------------

function Stepper({ current }: { current: number }) {
  const n = STEPS.length
  return (
    <div className="ton-steps" style={{ ["--n" as string]: n }} aria-label="Progress">
      <span className="ton-steps__track" />
      <span className="ton-steps__fill" style={{ width: `calc(${current / (n - 1)} * (100% - 100% / ${n}))` }} />
      {STEPS.map((label, i) => {
        const state = i < current ? "done" : i === current ? "current" : "todo"
        return (
          <div key={label} className="ton-step" data-state={state} aria-current={state === "current" ? "step" : undefined}>
            <span className="ton-step__dot">
              {state === "done" ? <HugeiconsIcon icon={Tick02Icon} className="size-4" strokeWidth={2.5} /> : i + 1}
            </span>
            <span className="truncate">{label}</span>
          </div>
        )
      })}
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
    <form onSubmit={handleSubmit(submit)} className="flex flex-col gap-5">
      <Field data-invalid={!!errors.name || undefined}>
        <FieldLabel htmlFor="name">Name</FieldLabel>
        <Input id="name" aria-invalid={!!errors.name || undefined} {...register("name")} />
        {errors.name && <p className="text-sm text-[var(--ton-down)]">{errors.name.message}</p>}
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
        {errors.base_url && <p className="text-sm text-[var(--ton-down)]">{errors.base_url.message}</p>}
      </Field>
      <Field>
        <FieldLabel>Icon</FieldLabel>
        <IconPicker value={icon} onChange={setIcon} />
        <FieldDescription>Shown in the sidebar and bot switcher.</FieldDescription>
      </Field>
      <TonButton type="submit" tone="primary" size="l" className="mt-1 w-full" disabled={pending}>
        {pending && <Spinner data-icon="inline-start" />}
        Register &amp; mint secret
      </TonButton>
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
    <div className="flex flex-col gap-5">
      <div className="ton-notice" data-tone="amber">
        <HugeiconsIcon icon={Alert02Icon} />
        <div>
          <div className="font-semibold">Save this secret now</div>
          <div className="text-[var(--ton-text-2)]">
            It is shown only once. Configure it as the bot's shared HMAC secret.
          </div>
        </div>
      </div>

      <CopyField label="Bot ID" value={bot.id} onCopy={() => void copy(bot.id, "Bot ID")} />
      <CopyField label="HMAC secret" value={bot.secret} onCopy={() => void copy(bot.secret, "Secret")} />

      <div className="flex items-center justify-between gap-3 rounded-2xl bg-[var(--ton-hover)] py-2.5 pr-2.5 pl-4">
        <span className="text-sm text-[var(--ton-text-2)]">Verify BotMother can reach the bot.</span>
        <TonButton size="s" tone="primary" onClick={test} disabled={pending}>
          {pending && <Spinner data-icon="inline-start" />}
          Test connection
        </TonButton>
      </div>

      {result && (
        <div className="t-pop">
          {result.reachable ? (
            <div className="ton-notice" data-tone="green">
              <HugeiconsIcon icon={CheckmarkCircle02Icon} />
              <div>
                <div className="font-semibold">Reachable</div>
                <div className="text-[var(--ton-text-2)]">The bot responded to a signed health check.</div>
              </div>
            </div>
          ) : (
            <div className="ton-notice" data-tone="red">
              <HugeiconsIcon icon={Alert02Icon} />
              <div>
                <div className="font-semibold">Unreachable</div>
                <div className="text-[var(--ton-text-2)]">{result.error ?? "No response from the bot."}</div>
              </div>
            </div>
          )}
        </div>
      )}

      <TonButton tone="primary" size="l" className="w-full" onClick={onNext} disabled={!result?.reachable}>
        Continue to import
      </TonButton>
    </div>
  )
}

function CopyField({ label, value, onCopy }: { label: string; value: string; onCopy: () => void }) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <span className="text-[13px] font-medium text-[var(--ton-text-2)]">{label}</span>
      <div className="ton-copyfield">
        <code title={value}>{value}</code>
        <button type="button" className="ton-iconbtn" onClick={onCopy} aria-label={`Copy ${label}`}>
          <HugeiconsIcon icon={Copy01Icon} />
        </button>
      </div>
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
    <div className="flex flex-col gap-5">
      <div className="flex items-center justify-between gap-3 rounded-2xl bg-[var(--ton-hover)] py-2.5 pr-2.5 pl-4">
        <span className="min-w-0 truncate text-sm text-[var(--ton-text-2)]">
          {staged ? `schema v${staged.version} · ${staged.hash.slice(0, 12)}…` : "Nothing fetched yet."}
        </span>
        <TonButton size="s" tone={staged ? "secondary" : "primary"} onClick={fetchSchema} disabled={pending}>
          {pending && <Spinner data-icon="inline-start" />}
          {staged ? "Fetch again" : "Fetch schema"}
        </TonButton>
      </div>

      {staged && (
        <div className="t-pop flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {staged.valid ? <Tag tone="green">Valid</Tag> : <Tag tone="red">{errors.length} error(s)</Tag>}
            {warnings.length > 0 && <Tag tone="amber">{warnings.length} warning(s)</Tag>}
          </div>

          {errors.length > 0 && (
            <div className="ton-notice" data-tone="red">
              <HugeiconsIcon icon={Alert02Icon} />
              <div className="min-w-0">
                <div className="font-semibold">Structural errors</div>
                <ul className="mt-1 flex flex-col gap-1 text-[var(--ton-text-2)]">
                  {errors.map((e) => (
                    <li key={e.pointer}>
                      <code className="ton-mono !text-xs text-[var(--ton-text)]">{e.pointer}</code> — {e.message}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </div>
      )}

      <TonButton tone="primary" size="l" className="w-full" onClick={() => staged && onNext(staged)} disabled={!staged?.valid}>
        Continue to dry run
      </TonButton>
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
    <div className="flex flex-col gap-5">
      {result ? (
        <div className="ton-kv">
          {result.resources.map((r) => (
            <div key={r.id} className="t-pop">
              <span className="ton-mono">{r.id}</span>
              {r.rows_ok ? <Tag tone="green">{r.row_count} rows</Tag> : <Tag tone="red">{r.error ?? "failed"}</Tag>}
            </div>
          ))}
        </div>
      ) : null}

      <TonButton tone={result?.ok ? "secondary" : "primary"} size={result?.ok ? "m" : "l"} className="w-full" onClick={run} disabled={pending}>
        {pending && <Spinner data-icon="inline-start" />}
        {result ? "Run again" : "Run dry run"}
      </TonButton>

      {result?.ok && (
        <TonButton tone="primary" size="l" className="w-full" onClick={onNext}>
          Continue to activate
        </TonButton>
      )}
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
    <div className="flex flex-col gap-5">
      <div className="ton-notice" data-tone="green">
        <HugeiconsIcon icon={CheckmarkCircle02Icon} />
        <div>
          <div className="font-semibold">Ready to activate</div>
          <div className="text-[var(--ton-text-2)]">
            Schema v{staged.version} passed validation and a dry run. Activating makes it {bot.name}'s live schema.
          </div>
        </div>
      </div>
      <TonButton tone="primary" size="l" className="w-full" onClick={activate} disabled={pending}>
        {pending && <Spinner data-icon="inline-start" />}
        Activate {bot.name}
      </TonButton>
    </div>
  )
}
