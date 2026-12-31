import { useState, type ReactNode } from "react"
import { Navigate, useLocation, useNavigate, useParams } from "react-router-dom"
import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { z } from "zod"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

import {
  Alert,
  AlertActions,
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
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@workspace/ui/components/field"
import { Input } from "@workspace/ui/components/input"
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
import { Spinner } from "@workspace/ui/components/spinner"
import { StepsBar } from "@workspace/ui/components/steps"

import {
  bots,
  type BotSummary,
  type ConnectionResult,
  type DryRunResult,
  type SavedSchema,
} from "@/lib/api"
import { BOT_ICON_CHOICES } from "@/lib/bot-icons"
import { connectSteps, openStep, type ConnectStep } from "@/lib/connectSteps"
import { plural } from "@/lib/text"
import { IconPicker } from "@/components/IconPicker"
import { CopyField, ErrorNotice } from "@/components/page"
import { errorText } from "@/lib/error"

// The wizard walks an operator from "no bot" to "active bot", enforcing the
// contract order the backend requires: register -> connect -> import+validate
// -> dry-run (mandatory) -> activate (refused server-side without a dry-run).
//
// The step is in the URL and what it needs comes from the server, so Back,
// Forward and a reload all land where the person was. Only the secret and the
// results of a test live in this page: they are gone after a reload, and each
// step offers to make them again.

const registerSchema = z.object({
  name: z.string().min(1, "Name is required."),
  base_url: z.string().url("Enter a valid URL (https://…)."),
})
type RegisterValues = z.infer<typeof registerSchema>

const STEP_COPY: Record<
  ConnectStep,
  { label: string; title: string; description: string }
> = {
  register: {
    label: "Register",
    title: "Register the bot",
    description:
      "Name it and tell BotMother where its contract endpoints live.",
  },
  connect: {
    label: "Connect",
    title: "Connect",
    description:
      "Give the bot its shared secret, then check BotMother can reach it.",
  },
  import: {
    label: "Import",
    title: "Import schema",
    description: "Fetch the schema from the bot and validate its structure.",
  },
  "dry-run": {
    label: "Dry run",
    title: "Dry run",
    description:
      "Probe every resource against the live bot. Required before activation.",
  },
  activate: {
    label: "Activate",
    title: "Activate",
    description: "Make the validated schema the bot's live schema.",
  },
}

const stepPath = (botId: string, step: ConnectStep) =>
  `/connect/${botId}/${step}`

export function ConnectBotPage() {
  const { id, step } = useParams<{ id: string; step: string }>()
  // Here, above the steps, so that going back and forward keeps them.
  const [secret, setSecret] = useState<{ botId: string; value: string }>()

  if (!id)
    return (
      <Frame step="register">
        <RegisterStep
          onRegistered={(botId, value) => setSecret({ botId, value })}
        />
      </Frame>
    )
  return (
    <Setup
      key={id}
      botId={id}
      wanted={step}
      secret={secret?.botId === id ? secret.value : undefined}
      onSecret={(value) => setSecret({ botId: id, value })}
    />
  )
}

/** The page around a step. Its Back goes one step back, then out. */
function Frame({
  botId,
  step,
  children,
}: {
  botId?: string
  step?: ConnectStep
  children: ReactNode
}) {
  const navigate = useNavigate()
  const from = (useLocation().state as { from?: ConnectStep } | null)?.from
  const index = step ? connectSteps.indexOf(step) : 0
  const previous = connectSteps[index - 1]

  const goBack = () => {
    if (botId && previous) {
      // The entry before this one is that step already, unless the page was
      // opened here.
      if (from === previous) navigate(-1)
      else navigate(stepPath(botId, previous), { replace: true })
    } else if (window.history.state?.idx > 0) navigate(-1)
    else navigate("/")
  }

  return (
    <>
      <PageHeader>
        <PageHeaderStart>
          <PageHeaderBack onClick={goBack} />
        </PageHeaderStart>
        <PageHeaderContent>
          <PageHeaderTitle>Connect a bot</PageHeaderTitle>
        </PageHeaderContent>
      </PageHeader>
      <main className="mx-auto flex max-w-150 flex-col gap-6 p-4">
        {step && (
          <StepsBar
            value={index + 1}
            count={connectSteps.length}
            label={STEP_COPY[step].label}
          />
        )}
        {children}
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
  step: ConnectStep
  footer: ReactNode
  children?: ReactNode
}) {
  const { title, description } = STEP_COPY[step]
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

/** The steps of a bot that is registered. */
function Setup({
  botId,
  wanted,
  secret,
  onSecret,
}: {
  botId: string
  wanted?: string
  secret?: string
  onSecret: (secret: string) => void
}) {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [connection, setConnection] = useState<ConnectionResult>()
  const [dryRun, setDryRun] = useState<DryRunResult>()

  const detail = useQuery({
    queryKey: ["bot-workspace", botId],
    queryFn: () => bots.get(botId),
  })
  const stagedKey = ["staged-schema", botId]
  const saved = useQuery({
    queryKey: stagedKey,
    queryFn: () => bots.stagedSchema(botId),
  })

  const bot = detail.data?.bot
  if (bot && bot.status !== "pending")
    return <Navigate to={`/bots/${botId}`} replace />
  const failed = detail.error ? detail : saved.error ? saved : null
  if (failed)
    return (
      <Frame>
        <ErrorNotice
          title="Could not load the bot"
          error={failed.error}
          onRetry={() => failed.refetch()}
        />
      </Frame>
    )
  if (!bot || saved.data === undefined)
    return (
      <Frame>
        <Spinner className="size-7 self-center text-muted-foreground" />
      </Frame>
    )

  const staged = saved.data
  const step = openStep(wanted, staged)
  if (step !== wanted) return <Navigate to={stepPath(botId, step)} replace />

  const go = (next: ConnectStep) =>
    navigate(stepPath(botId, next), { state: { from: step } })
  const setStaged = (schema: SavedSchema | null) => {
    setDryRun(undefined)
    qc.setQueryData(stagedKey, schema)
  }

  return (
    <Frame botId={botId} step={step}>
      {step === "register" && (
        <RegisterStep
          bot={bot}
          onSaved={(moved) => {
            if (moved) {
              setConnection(undefined)
              setStaged(null)
            }
            go("connect")
          }}
        />
      )}
      {step === "connect" && (
        <ConnectStepCard
          bot={bot}
          secret={secret}
          onSecret={(value) => {
            setConnection(undefined)
            onSecret(value)
          }}
          result={connection}
          onResult={setConnection}
          // It has answered before if there is a schema from it.
          canContinue={connection ? connection.reachable : !!staged}
          onNext={() => go("import")}
        />
      )}
      {step === "import" && (
        <ImportStep
          bot={bot}
          staged={staged}
          onStaged={setStaged}
          onNext={() => go("dry-run")}
        />
      )}
      {step === "dry-run" && staged && (
        <DryRunStep
          bot={bot}
          staged={staged}
          result={dryRun}
          onResult={(result) => {
            setDryRun(result)
            qc.setQueryData(stagedKey, {
              ...staged,
              // The server keeps an earlier success.
              dry_run_ok: staged.dry_run_ok || result.ok,
            })
          }}
          onNext={() => go("activate")}
        />
      )}
      {step === "activate" && staged && (
        <ActivateStep
          bot={bot}
          staged={staged}
          onDone={async () => {
            qc.invalidateQueries({ queryKey: ["bots"] })
            // Once it is loaded as active, this page leaves for the bot.
            await qc.invalidateQueries({ queryKey: ["bot-workspace", botId] })
          }}
        />
      )}
    </Frame>
  )
}

// ---- step 0: register ----------------------------------------------------

/** Registers a bot, or changes the one that was just registered. */
function RegisterStep({
  bot,
  onRegistered,
  onSaved,
}: {
  bot?: BotSummary
  onRegistered?: (botId: string, secret: string) => void
  onSaved?: (moved: boolean) => void
}) {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [pending, setPending] = useState(false)
  const [icon, setIcon] = useState<string>(bot?.icon || BOT_ICON_CHOICES[0])
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<RegisterValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: { name: bot?.name, base_url: bot?.base_url },
  })

  const create = async (v: RegisterValues) => {
    const made = await bots.register({ ...v, schema_source: "remote", icon })
    qc.invalidateQueries({ queryKey: ["bots"] })
    onRegistered?.(made.id, made.secret)
    // This entry becomes the bot's own, so Back opens it to edit and never
    // registers a second one.
    navigate(stepPath(made.id, "register"), { replace: true })
    navigate(stepPath(made.id, "connect"), { state: { from: "register" } })
  }

  const update = async (bot: BotSummary, v: RegisterValues) => {
    let next = bot
    if (v.name !== bot.name || icon !== bot.icon)
      next = await bots.updateProfile(bot.id, { name: v.name, icon })
    if (v.base_url !== bot.base_url)
      next = await bots.updateBaseURL(bot.id, v.base_url)
    if (next !== bot) {
      qc.invalidateQueries({ queryKey: ["bots"] })
      await qc.invalidateQueries({ queryKey: ["bot-workspace", bot.id] })
    }
    onSaved?.(next.base_url !== bot.base_url)
  }

  const submit = async (v: RegisterValues) => {
    setPending(true)
    try {
      await (bot ? update(bot, v) : create(v))
    } catch (e) {
      toast.error(bot ? "Could not save" : "Could not register", {
        description: errorText(e),
      })
    } finally {
      setPending(false)
    }
  }

  return (
    <form onSubmit={handleSubmit(submit)} noValidate>
      <StepCard
        step="register"
        footer={
          <Button type="submit" loading={pending} className="flex-1">
            {bot ? "Save and continue" : "Register"}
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

function ConnectStepCard({
  bot,
  secret,
  onSecret,
  result,
  onResult,
  canContinue,
  onNext,
}: {
  bot: BotSummary
  /** Not there after a reload, since the server never shows it again. */
  secret?: string
  onSecret: (secret: string) => void
  result?: ConnectionResult
  onResult: (result: ConnectionResult) => void
  canContinue: boolean
  onNext: () => void
}) {
  const [pending, setPending] = useState(false)
  const [renewing, setRenewing] = useState(false)

  const renew = async () => {
    setRenewing(true)
    try {
      onSecret((await bots.rotateSecret(bot.id)).secret)
    } catch (e) {
      toast.error("Could not make a new secret", { description: errorText(e) })
    } finally {
      setRenewing(false)
    }
  }

  const test = async () => {
    setPending(true)
    try {
      onResult(await bots.testConnection(bot.id))
    } catch (e) {
      toast.error("Test failed", { description: errorText(e) })
    } finally {
      setPending(false)
    }
  }

  return (
    <StepCard
      step="connect"
      footer={
        <>
          <Button
            variant={canContinue ? "secondary" : "default"}
            loading={pending}
            onClick={test}
            className="flex-1"
          >
            {result ? "Test again" : "Test connection"}
          </Button>
          {canContinue && (
            <Button onClick={onNext} className="flex-1">
              Continue
            </Button>
          )}
        </>
      }
    >
      {secret ? (
        <Alert variant="warning">
          <AlertTitle>Save this secret now</AlertTitle>
          <AlertDescription>
            It is shown only once. Set it as the shared HMAC secret of the bot.
          </AlertDescription>
        </Alert>
      ) : (
        <Alert>
          <AlertTitle>The secret was shown once</AlertTitle>
          <AlertDescription>
            If the bot already has it, test the connection. If you did not save
            it, make a new one and give that to the bot.
          </AlertDescription>
          <AlertActions>
            <Button
              size="sm"
              variant="secondary"
              loading={renewing}
              onClick={renew}
            >
              Make a new secret
            </Button>
          </AlertActions>
        </Alert>
      )}
      <CopyField id="bot-id" label="Bot ID" value={bot.id} />
      {secret && (
        <CopyField id="bot-secret" label="HMAC secret" value={secret} />
      )}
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
            <AlertTitle>
              {result.status ? "Not connected" : "Unreachable"}
            </AlertTitle>
            <AlertDescription>
              {result.error ?? "No response from the bot."}
              {result.status === 401 &&
                " Check the id, the secret and the clock of the bot."}
            </AlertDescription>
          </Alert>
        ))}
    </StepCard>
  )
}

// ---- step 2: import + validate ------------------------------------------

function ImportStep({
  bot,
  staged,
  onStaged,
  onNext,
}: {
  bot: BotSummary
  staged: SavedSchema | null
  onStaged: (schema: SavedSchema) => void
  onNext: () => void
}) {
  const [pending, setPending] = useState(false)

  const fetchSchema = async () => {
    setPending(true)
    try {
      onStaged({ ...(await bots.stageSchema(bot.id)), dry_run_ok: false })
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
      step="import"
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
            <Button onClick={onNext} className="flex-1">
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
  result,
  onResult,
  onNext,
}: {
  bot: BotSummary
  staged: SavedSchema
  result?: DryRunResult
  onResult: (result: DryRunResult) => void
  onNext: () => void
}) {
  const [pending, setPending] = useState(false)
  const passed = result ? result.ok : staged.dry_run_ok

  const run = async () => {
    setPending(true)
    try {
      onResult(await bots.dryRun(bot.id, staged.schema_id))
    } catch (e) {
      toast.error("Dry run failed", { description: errorText(e) })
    } finally {
      setPending(false)
    }
  }

  return (
    <StepCard
      step="dry-run"
      footer={
        <>
          <Button
            variant={passed ? "secondary" : "default"}
            loading={pending}
            onClick={run}
            className="flex-1"
          >
            {result || passed ? "Run again" : "Start dry run"}
          </Button>
          {passed && (
            <Button onClick={onNext} className="flex-1">
              Continue
            </Button>
          )}
        </>
      }
    >
      {!result && passed && (
        <Alert variant="success">
          <AlertTitle>The dry run passed</AlertTitle>
          <AlertDescription>
            Every table of schema v{staged.version} answered.
          </AlertDescription>
        </Alert>
      )}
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
  bot: BotSummary
  staged: SavedSchema
  onDone: () => Promise<void>
}) {
  const [pending, setPending] = useState(false)

  const activate = async () => {
    setPending(true)
    try {
      await bots.activate(bot.id, staged.schema_id)
      toast.success(`${bot.name} is now active`)
      await onDone()
    } catch (e) {
      toast.error("Activation failed", { description: errorText(e) })
      setPending(false)
    }
  }

  return (
    <StepCard
      step="activate"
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
