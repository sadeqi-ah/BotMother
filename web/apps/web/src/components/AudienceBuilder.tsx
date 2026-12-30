import { useEffect, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { HugeiconsIcon } from "@hugeicons/react"
import {
  Cancel01Icon,
  PlusSignIcon,
  StarIcon,
} from "@hugeicons/core-free-icons"
import { toast } from "sonner"

import { Button } from "@workspace/ui/components/button"
import { Combobox } from "@workspace/ui/components/combobox"
import { Input } from "@workspace/ui/components/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select"
import { Tabs, TabsList, TabsTrigger } from "@workspace/ui/components/tabs"
import {
  ToggleGroup,
  ToggleGroupItem,
} from "@workspace/ui/components/toggle-group"

import { bots, type SavedAudience } from "@/lib/api"
import {
  completeConditions,
  MAX_RULES,
  newRule,
  OPS,
  type ConditionsDraft,
  type RuleDraft,
} from "@/lib/audience"
import { useCanWrite } from "@/lib/auth"
import { useBotSchema } from "@/lib/botSchema"
import { getDottedValue } from "@/lib/renderers"
import type { AudienceField, Conditions, SchemaAudience } from "@/lib/schema"
import { useRowOptions } from "@/lib/useRowOptions"
import { errorText } from "@/lib/error"
import { ConfirmDialog } from "@/components/page"

/** A longer list than this gets a field to search in. */
const LONG_LIST = 10

interface AudienceBuilderProps {
  value: ConditionsDraft | undefined
  /** undefined = no conditions. Drafts are reported too: check them with
   * completeConditions before sending anything. */
  onChange: (value: ConditionsDraft | undefined) => void
}

// AudienceBuilder edits the conditions a bot declared. The panel only builds
// and stores them; matching and counting happen in the bot (I1).
export function AudienceBuilder({ value, onChange }: AudienceBuilderProps) {
  const bot = useBotSchema()
  const audience = bot?.schema.audience
  if (!bot || !audience) return null
  return (
    <Builder
      botId={bot.botId}
      audience={audience}
      value={value}
      onChange={onChange}
    />
  )
}

function Builder({
  botId,
  audience,
  value,
  onChange,
}: AudienceBuilderProps & { botId: string; audience: SchemaAudience }) {
  const { fields } = audience
  const rules = value?.rules ?? []
  const match = value?.match ?? "all"
  const complete = completeConditions(value, fields)
  const saved = useQuery({
    queryKey: ["audiences", botId],
    queryFn: () => bots.listAudiences(botId),
  })
  const own = saved.data?.audiences ?? []
  const picked = complete
    ? own.find((a) => sameConditions(a.conditions, complete))
    : undefined

  const setRules = (next: RuleDraft[]) =>
    onChange(next.length ? { match, rules: next } : undefined)

  return (
    <div className="@container flex min-w-0 flex-col gap-4">
      <StartingPoints
        audience={audience}
        saved={own}
        failed={saved.isError}
        current={complete}
        onPick={onChange}
      />

      {rules.length > 1 && (
        <Tabs
          value={match}
          onValueChange={(v) =>
            onChange({ match: v === "any" ? "any" : "all", rules })
          }
        >
          <TabsList aria-label="Match">
            <TabsTrigger value="all">All of these</TabsTrigger>
            <TabsTrigger value="any">Any of these</TabsTrigger>
          </TabsList>
        </Tabs>
      )}

      {rules.length > 0 && (
        <div className="flex flex-col gap-4 @min-[32rem]:gap-2">
          {rules.map((rule, i) => (
            <RuleRow
              // Rules have no identity of their own; every input is controlled.
              key={i}
              rule={rule}
              fields={fields}
              onChange={(r) =>
                setRules(rules.map((old, j) => (j === i ? r : old)))
              }
              onRemove={() => setRules(rules.filter((_, j) => j !== i))}
            />
          ))}
        </div>
      )}

      <Button
        type="button"
        size="sm"
        variant="soft"
        className="self-start"
        disabled={rules.length >= MAX_RULES}
        onClick={() =>
          setRules([
            ...rules,
            newRule(
              fields.find((f) => !rules.some((r) => r.field === f.field)) ??
                fields[0]!
            ),
          ])
        }
      >
        <HugeiconsIcon icon={PlusSignIcon} strokeWidth={2} />
        Add condition
      </Button>

      <div
        className="text-[13px]/[18px] font-medium text-muted-foreground"
        aria-live="polite"
      >
        {complete ? (
          <MatchCount botId={botId} audience={audience} conditions={complete} />
        ) : rules.length ? (
          "Finish every condition."
        ) : (
          "No conditions yet."
        )}
      </div>

      {complete &&
        (picked ? (
          <DeleteSaved botId={botId} audience={picked} />
        ) : (
          <SaveAs botId={botId} conditions={complete} />
        ))}
    </div>
  )
}

const conditionsKey = (c: Conditions) =>
  JSON.stringify([c.match, c.rules.map((r) => [r.field, r.op, r.value])])
const sameConditions = (a: Conditions, b: Conditions) =>
  conditionsKey(a) === conditionsKey(b)

/** Field, comparison and value. With little room the field has a line of its
 * own, with the button that removes the condition at its end. */
function RuleRow({
  rule,
  fields,
  onChange,
  onRemove,
}: {
  rule: RuleDraft
  fields: AudienceField[]
  onChange: (r: RuleDraft) => void
  onRemove: () => void
}) {
  const field = fields.find((f) => f.field === rule.field)
  const ops = field ? OPS[field.type] : []
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_auto] items-center gap-2 @min-[32rem]:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1.3fr)_auto]">
      <Select
        value={rule.field}
        onValueChange={(v) => {
          const next = fields.find((f) => f.field === v)
          if (next) onChange(newRule(next))
        }}
      >
        <SelectTrigger
          aria-label="Field"
          className="col-span-2 @min-[32rem]:col-span-1"
        >
          <SelectValue>
            {field?.title ?? `${rule.field} (no longer available)`}
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          {fields.map((f) => (
            <SelectItem key={f.field} value={f.field}>
              {f.title}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button
        type="button"
        size="icon-sm"
        variant="ghost"
        aria-label={`Remove the condition ${field?.title ?? rule.field}`}
        className="@min-[32rem]:order-last"
        onClick={onRemove}
      >
        <HugeiconsIcon icon={Cancel01Icon} strokeWidth={2} />
      </Button>
      <Select
        value={rule.op}
        onValueChange={(v) => onChange({ ...rule, op: v as RuleDraft["op"] })}
      >
        <SelectTrigger aria-label="Comparison">
          <SelectValue>
            {ops.find((o) => o.op === rule.op)?.label ?? rule.op}
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          {ops.map((o) => (
            <SelectItem key={o.op} value={o.op}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <div className="col-span-2 min-w-0 @min-[32rem]:col-span-1">
        {field?.type === "enum" ? (
          <EnumValue
            // Its options and what is typed belong to one field.
            key={field.field}
            field={field}
            value={rule.value}
            onChange={(value) => onChange({ ...rule, value })}
          />
        ) : (
          <Input
            type="number"
            step="any"
            inputMode="decimal"
            aria-label="Value"
            placeholder="Value"
            value={rule.value ?? ""}
            onChange={(e) => {
              const n = e.target.valueAsNumber
              onChange({ ...rule, value: Number.isNaN(n) ? undefined : n })
            }}
          />
        )}
      </div>
    </div>
  )
}

function EnumValue({
  field,
  value,
  onChange,
}: {
  field: AudienceField
  value: string | number | undefined
  onChange: (v: string | number | undefined) => void
}) {
  const rows = useRowOptions(field["x-options-from"])
  const options =
    field.options?.map((o) => ({ value: o as string | number, label: o })) ??
    rows.options
  if (rows.failed)
    return (
      <Input
        aria-label="Value"
        placeholder="ID"
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value.trim() || undefined)}
      />
    )
  const current = value === undefined ? null : String(value)
  const pick = (v: string | null) =>
    onChange(options.find((o) => String(o.value) === v)?.value)
  const missing =
    current !== null &&
    !rows.loading &&
    !options.some((o) => String(o.value) === current)
      ? `#${current} (not found)`
      : null

  if (options.length > LONG_LIST)
    return (
      <Combobox
        aria-label="Value"
        placeholder="Search"
        value={current}
        onValueChange={pick}
        options={[
          ...(missing ? [{ value: current!, label: missing }] : []),
          ...options.map((o) => ({ value: String(o.value), label: o.label })),
        ]}
      />
    )
  return (
    <Select value={current ?? ""} onValueChange={pick}>
      <SelectTrigger aria-label="Value" disabled={rows.loading}>
        <SelectValue placeholder={rows.loading ? "Loading…" : "Select"}>
          {missing ?? undefined}
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value} value={String(o.value)}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

function MatchCount({
  botId,
  audience,
  conditions,
}: {
  botId: string
  audience: SchemaAudience
  conditions: Conditions
}) {
  const res = useBotSchema()?.schema.resources.find(
    (r) => r.id === audience.resource_id
  )
  const json = JSON.stringify(conditions)
  // Typing "5000" should ask the bot once, not four times.
  const [settled, setSettled] = useState(json)
  useEffect(() => {
    const t = setTimeout(() => setSettled(json), 400)
    return () => clearTimeout(t)
  }, [json])

  const q = useQuery({
    queryKey: ["resource", botId, audience.resource_id, "count", settled],
    enabled: !!audience.count_path && !!res,
    retry: false,
    queryFn: () =>
      bots.getResource(botId, audience.resource_id, {
        [audience.param]: settled,
        ...(res!.request.pagination === "cursor" ? { limit: "1" } : {}),
      }),
  })
  if (!audience.count_path) return null
  if (q.isError)
    return `Could not count: ${errorText(q.error, "the bot did not answer.")}`
  const n = getDottedValue(q.data, audience.count_path)
  if (settled !== json || q.isLoading) return "Counting…"
  if (typeof n !== "number") return "The bot did not say how many match."
  return (
    <>
      <div className="text-[17px]/5.5 font-bold text-foreground tabular-nums">
        {n.toLocaleString()} {n === 1 ? "user matches" : "users match"}
      </div>
      Counted by the bot just now
    </>
  )
}

/** Presets come from the bot's schema; saved ones from the panel. */
function StartingPoints({
  audience,
  saved,
  failed,
  current,
  onPick,
}: {
  audience: SchemaAudience
  saved: SavedAudience[]
  failed: boolean
  current: Conditions | null
  onPick: (c: ConditionsDraft) => void
}) {
  const points = [
    ...(audience.presets ?? []).map((p) => ({
      id: `preset:${p.title}`,
      name: p.title,
      conditions: p.conditions,
      saved: false,
    })),
    ...saved.map((a) => ({ ...a, saved: true })),
  ]
  if (!points.length && !failed) return null
  const active = current
    ? points.find((p) => sameConditions(p.conditions, current))?.id
    : undefined

  return (
    <div className="flex flex-col gap-2">
      <span className="text-[13px]/[18px] font-medium text-muted-foreground">
        {failed ? "Saved audiences could not be loaded." : "Start from"}
      </span>
      <ToggleGroup
        type="single"
        size="sm"
        aria-label="Start from"
        value={active ?? ""}
        onValueChange={(id) => {
          const point = points.find((p) => p.id === id)
          if (point) onPick(point.conditions)
        }}
      >
        {points.map((p) => (
          <ToggleGroupItem key={p.id} value={p.id}>
            {p.saved && (
              <HugeiconsIcon
                icon={StarIcon}
                strokeWidth={2}
                aria-label="Saved"
              />
            )}
            <span dir="auto">{p.name}</span>
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  )
}

function DeleteSaved({
  botId,
  audience,
}: {
  botId: string
  audience: SavedAudience
}) {
  const canWrite = useCanWrite()
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const remove = useMutation({
    mutationFn: () => bots.deleteAudience(botId, audience.id),
    onSuccess: () => {
      setOpen(false)
      return queryClient.invalidateQueries({ queryKey: ["audiences", botId] })
    },
    onError: (e) =>
      toast.error("Could not delete the audience", {
        description: errorText(e),
      }),
  })
  if (!canWrite) return null
  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="self-start"
        onClick={() => setOpen(true)}
      >
        Delete saved audience
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={`Delete “${audience.name}”?`}
        description="Everyone in this workspace loses this saved audience. The conditions you have open stay."
        confirmLabel="Delete"
        pending={remove.isPending}
        onConfirm={() => remove.mutate()}
      />
    </>
  )
}

function SaveAs({
  botId,
  conditions,
}: {
  botId: string
  conditions: Conditions
}) {
  const canWrite = useCanWrite()
  const queryClient = useQueryClient()
  const [name, setName] = useState<string | null>(null)
  const save = useMutation({
    mutationFn: (n: string) => bots.createAudience(botId, n, conditions),
    onSuccess: () => {
      toast.success("Audience saved")
      setName(null)
      queryClient.invalidateQueries({ queryKey: ["audiences", botId] })
    },
    onError: (e) =>
      toast.error("Could not save the audience", {
        description: errorText(e),
      }),
  })
  if (!canWrite) return null
  if (name === null)
    return (
      <Button
        type="button"
        size="sm"
        variant="secondary"
        className="self-start"
        onClick={() => setName("")}
      >
        Save this audience
      </Button>
    )
  const submit = () =>
    name.trim() && !save.isPending && save.mutate(name.trim())
  return (
    <div className="flex items-center gap-2">
      <Input
        autoFocus
        dir="auto"
        maxLength={80}
        aria-label="Audience name"
        placeholder="Name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return
          e.preventDefault()
          submit()
        }}
      />
      <Button
        type="button"
        variant="secondary"
        loading={save.isPending}
        disabled={!name.trim()}
        onClick={submit}
      >
        Save
      </Button>
    </div>
  )
}
