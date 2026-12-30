import { useState, type ReactNode } from "react"
import { useNavigate } from "react-router-dom"
import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { z } from "zod"
import { useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@workspace/ui/components/alert"
import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card"
import { CopyButton } from "@workspace/ui/components/copy-button"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@workspace/ui/components/field"
import { Input } from "@workspace/ui/components/input"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@workspace/ui/components/input-group"
import {
  Item,
  ItemActions,
  ItemContent,
  ItemGroup,
  ItemTitle,
} from "@workspace/ui/components/item"
import {
  PageHeader,
  PageHeaderBack,
  PageHeaderContent,
  PageHeaderStart,
  PageHeaderTitle,
} from "@workspace/ui/components/page-header"
import { StepsBar } from "@workspace/ui/components/steps"

import {
  bots,
  type RegisteredBot,
  type StagedSchema,
  type ConnectionResult,
  type DryRunResult,
} from "@/lib/api"
import { BOT_ICON_CHOICES } from "@/lib/bot-icons"
import { plural } from "@/lib/text"
import { IconPicker } from "@/components/IconPicker"
import { errorText } from "@/lib/error"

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
  0: [
    "Register the bot",
    "Name it and tell BotMother where its contract endpoints live.",
  ],
  1: [
    "Connect",
    "Give the bot its shared secret, then check BotMother can reach it.",
  ],
  2: [
    "Import schema",
    "Fetch the schema from the bot and validate its structure.",
  ],
  3: [
    "Dry run",
    "Probe every resource against the live bot. Required before activation.",
  ],
  4: ["Activate", "Make the validated schema the bot's live schema."],
}

export function ConnectBotPage() {
  const navigate = useNavigate()
  return (
    <>
      <PageHeader>
        <PageHeaderStart>
          <PageHeaderBack onClick={() => navigate(-1)} />
        </PageHeaderStart>
        <PageHeaderContent>
          <PageHeaderTitle>Connect a bot</PageHeaderTitle>
        </PageHeaderContent>
      </PageHeader>
      <main className="mx-auto flex max-w-150 flex-col gap-6 p-4">
        <WizardBody
          onDone={(botId) => navigate(botId ? `/bots/${botId}` : "/")}
        />
      </main>
    </>
  )
}

/** One step: what it is for, its content and its buttons. */
function StepCard({
  step,
  footer,
  children,
}: {
  step: StepIndex
  footer: ReactNode
  children?: ReactNode
}) {
  const [title, description] = STEP_COPY[step]
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      {children && (
        <CardContent className="flex flex-col gap-4">{children}</CardContent>
      )}
      <CardFooter>{footer}</CardFooter>
    </Card>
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
      <StepsBar value={step + 1} count={STEPS.length} label={STEPS[step]} />
      {step === 0 && (
        <RegisterStep
          onNext={(b) => {
            setBot(b)
            refreshList()
            setStep(1)
          }}
        />
      )}
      {step === 1 && bot && <ConnectStep bot={bot} onNext={() => setStep(2)} />}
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
    </>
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
      toast.error("Could not register", { description: errorText(e) })
    } finally {
      setPending(false)
    }
  }

  return (
    <form onSubmit={handleSubmit(submit)} noValidate>
      <StepCard
        step={0}
        footer={
          <Button type="submit" loading={pending} className="flex-1">
            Register
          </Button>
        }
      >
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="name">Name</FieldLabel>
            <Input
              id="name"
              dir="auto"
              autoFocus
              aria-invalid={!!errors.name || undefined}
              aria-describedby="name-error"
              {...register("name")}
            />
            <FieldError id="name-error">{errors.name?.message}</FieldError>
          </Field>
          <Field>
            <FieldLabel htmlFor="base_url">Base URL</FieldLabel>
            <Input
              id="base_url"
              dir="ltr"
              inputMode="url"
              spellCheck={false}
              placeholder="https://bot.example.com"
              aria-invalid={!!errors.base_url || undefined}
              aria-describedby="base_url-hint"
              {...register("base_url")}
            />
            {errors.base_url ? (
              <FieldError id="base_url-hint">
                {errors.base_url.message}
              </FieldError>
            ) : (
              <FieldDescription id="base_url-hint">
                Where the contract endpoints of the bot are.
              </FieldDescription>
            )}
          </Field>
          <Field>
            <FieldLabel id="bot-icon">Icon</FieldLabel>
            <IconPicker
              aria-labelledby="bot-icon"
              value={icon}
              onChange={setIcon}
            />
          </Field>
        </FieldGroup>
      </StepCard>
    </form>
  )
}

// ---- step 1: connect (show secret + health probe) ------------------------

function ConnectStep({
  bot,
  onNext,
}: {
  bot: RegisteredBot
  onNext: () => void
}) {
  const [result, setResult] = useState<ConnectionResult | null>(null)
  const [pending, setPending] = useState(false)

  const test = async () => {
    setPending(true)
    try {
      setResult(await bots.testConnection(bot.id))
    } catch (e) {
      toast.error("Test failed", { description: errorText(e) })
    } finally {
      setPending(false)
    }
  }

  return (
    <StepCard
      step={1}
      footer={
        <>
          <Button
            variant={result?.reachable ? "secondary" : "default"}
            loading={pending}
            onClick={test}
            className="flex-1"
          >
            {result ? "Test again" : "Test connection"}
          </Button>
          {result?.reachable && (
            <Button onClick={onNext} className="flex-1">
              Continue
            </Button>
          )}
        </>
      }
    >
      <Alert variant="warning">
        <AlertTitle>Save this secret now</AlertTitle>
        <AlertDescription>
          It is shown only once. Set it as the shared HMAC secret of the bot.
        </AlertDescription>
      </Alert>
      <CopyField id="bot-id" label="Bot ID" value={bot.id} />
      <CopyField id="bot-secret" label="HMAC secret" value={bot.secret} />
      {result &&
        (result.reachable ? (
          <Alert variant="success">
            <AlertTitle>Reachable</AlertTitle>
            <AlertDescription>
              The bot answered a signed health check.
            </AlertDescription>
          </Alert>
        ) : (
          <Alert variant="destructive">
            <AlertTitle>Unreachable</AlertTitle>
            <AlertDescription>
              {result.error ?? "No response from the bot."}
            </AlertDescription>
          </Alert>
        ))}
    </StepCard>
  )
}

function CopyField({
  id,
  label,
  value,
}: {
  id: string
  label: string
  value: string
}) {
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <InputGroup>
        <InputGroupInput
          id={id}
          dir="ltr"
          readOnly
          value={value}
          onFocus={(e) => e.currentTarget.select()}
        />
        <InputGroupAddon align="inline-end">
          <CopyButton
            size="icon-sm"
            variant="ghost"
            value={value}
            aria-label={`Copy ${label}`}
          />
        </InputGroupAddon>
      </InputGroup>
    </Field>
  )
}

// ---- step 2: import + validate ------------------------------------------

function ImportStep({
  bot,
  onNext,
}: {
  bot: RegisteredBot
  onNext: (s: StagedSchema) => void
}) {
  const [staged, setStaged] = useState<StagedSchema | null>(null)
  const [pending, setPending] = useState(false)

  const fetchSchema = async () => {
    setPending(true)
    try {
      setStaged(await bots.stageSchema(bot.id))
    } catch (e) {
      toast.error("Import failed", { description: errorText(e) })
    } finally {
      setPending(false)
    }
  }

  const errors = staged?.validation.errors ?? []
  const warnings = staged?.validation.warnings ?? []

  return (
    <StepCard
      step={2}
      footer={
        <>
          <Button
            variant={staged?.valid ? "secondary" : "default"}
            loading={pending}
            onClick={fetchSchema}
            className="flex-1"
          >
            {staged ? "Fetch again" : "Fetch schema"}
          </Button>
          {staged?.valid && (
            <Button onClick={() => onNext(staged)} className="flex-1">
              Continue
            </Button>
          )}
        </>
      }
    >
      {staged && (
        <Alert variant={staged.valid ? "success" : "destructive"}>
          <AlertTitle>
            {staged.valid
              ? `Schema v${staged.version} is valid`
              : `Schema v${staged.version} has ${plural(errors.length, "error")}`}
          </AlertTitle>
          <AlertDescription>
            {errors.length > 0 ? (
              <Problems list={errors} />
            ) : (
              `Hash ${staged.hash.slice(0, 12)}…`
            )}
          </AlertDescription>
        </Alert>
      )}
      {warnings.length > 0 && (
        <Alert variant="warning">
          <AlertTitle>{plural(warnings.length, "warning")}</AlertTitle>
          <AlertDescription>
            <Problems list={warnings} />
          </AlertDescription>
        </Alert>
      )}
    </StepCard>
  )
}

function Problems({ list }: { list: { pointer: string; message: string }[] }) {
  return (
    <ul className="flex flex-col gap-1">
      {list.map((e, i) => (
        <li key={i} className="wrap-anywhere">
          <code>{e.pointer}</code>: {e.message}
        </li>
      ))}
    </ul>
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
      toast.error("Dry run failed", { description: errorText(e) })
    } finally {
      setPending(false)
    }
  }

  return (
    <StepCard
      step={3}
      footer={
        <>
          <Button
            variant={result?.ok ? "secondary" : "default"}
            loading={pending}
            onClick={run}
            className="flex-1"
          >
            {result ? "Run again" : "Start dry run"}
          </Button>
          {result?.ok && (
            <Button onClick={onNext} className="flex-1">
              Continue
            </Button>
          )}
        </>
      }
    >
      {result && (
        <ItemGroup>
          {result.resources.map((r) => (
            <Item key={r.id}>
              <ItemContent>
                <ItemTitle>{r.id}</ItemTitle>
              </ItemContent>
              <ItemActions>
                {r.rows_ok ? (
                  <Badge variant="success">{plural(r.row_count, "row")}</Badge>
                ) : (
                  <Badge variant="destructive">{r.error ?? "Failed"}</Badge>
                )}
              </ItemActions>
            </Item>
          ))}
        </ItemGroup>
      )}
    </StepCard>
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
      toast.success(`${bot.name} is now active`)
      onDone()
    } catch (e) {
      toast.error("Activation failed", { description: errorText(e) })
      setPending(false)
    }
  }

  return (
    <StepCard
      step={4}
      footer={
        <Button loading={pending} onClick={activate} className="flex-1">
          Activate {bot.name}
        </Button>
      }
    >
      <Alert variant="success">
        <AlertTitle>Ready to activate</AlertTitle>
        <AlertDescription>
          Schema v{staged.version} passed validation and the dry run.
        </AlertDescription>
      </Alert>
    </StepCard>
  )
}
