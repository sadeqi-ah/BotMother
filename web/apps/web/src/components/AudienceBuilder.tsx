import { useEffect, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { HugeiconsIcon } from "@hugeicons/react"
import { Cancel01Icon, PlusSignIcon } from "@hugeicons/core-free-icons"

import { Input } from "@workspace/ui/components/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select"
import { toast } from "@workspace/ui/components/toast"

import { ApiError, bots } from "@/lib/api"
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
import { TonButton } from "@/components/ton/ui"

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

  const setRules = (next: RuleDraft[]) =>
    onChange(next.length ? { match, rules: next } : undefined)

  return (
    <div className="flex flex-col gap-3 rounded-2xl bg-[var(--ton-hover)] p-3.5">
      <StartingPoints
        botId={botId}
        audience={audience}
        current={complete}
        onPick={onChange}
      />

      {rules.length > 1 && (
        <Select
          value={match}
          onValueChange={(v) =>
            onChange({ match: v === "any" ? "any" : "all", rules })
          }
        >
          <SelectTrigger className="ton-pill self-start" aria-label="Match">
            <SelectValue>
              {(v) =>
                v === "any" ? "Match any condition" : "Match every condition"
              }
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Match every condition</SelectItem>
            <SelectItem value="any">Match any condition</SelectItem>
          </SelectContent>
        </Select>
      )}

      {rules.map((rule, i) => (
        <RuleRow
          // Rules have no identity of their own; every input is controlled.
          key={i}
          rule={rule}
          fields={fields}
          onChange={(r) => setRules(rules.map((old, j) => (j === i ? r : old)))}
          onRemove={() => setRules(rules.filter((_, j) => j !== i))}
        />
      ))}

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <button
          type="button"
          className="ton-pill"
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
          <HugeiconsIcon icon={PlusSignIcon} />
          Add condition
        </button>
        <span className="text-xs text-[var(--ton-text-2)]" aria-live="polite">
          {complete ? (
            <MatchCount
              botId={botId}
              audience={audience}
              conditions={complete}
            />
          ) : rules.length ? (
            "Finish every condition to continue."
          ) : (
            "No conditions yet."
          )}
        </span>
      </div>
      {complete && <SaveAs botId={botId} conditions={complete} />}
    </div>
  )
}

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
    <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_auto] items-center gap-2">
      <Select
        value={rule.field}
        onValueChange={(v) => {
          const next = fields.find((f) => f.field === v)
          if (next) onChange(newRule(next))
        }}
      >
        <SelectTrigger size="sm" aria-label="Field" className="col-span-2">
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
      <Select
        value={rule.op}
        onValueChange={(v) => onChange({ ...rule, op: v as RuleDraft["op"] })}
      >
        <SelectTrigger size="sm" aria-label="Comparison">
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
      <div className="min-w-0">
        {field?.type === "enum" ? (
          <EnumValue
            field={field}
            value={rule.value}
            onChange={(value) => onChange({ ...rule, value })}
          />
        ) : (
          <Input
            type="number"
            step="any"
            aria-label="Value"
            value={rule.value ?? ""}
            onChange={(e) => {
              const n = e.target.valueAsNumber
              onChange({ ...rule, value: Number.isNaN(n) ? undefined : n })
            }}
          />
        )}
      </div>
      <button
        type="button"
        aria-label="Remove condition"
        className="col-start-3 row-start-1 flex size-8 items-center justify-center rounded-full text-[var(--ton-text-2)] hover:bg-[var(--ton-divider)]"
        onClick={onRemove}
      >
        <HugeiconsIcon icon={Cancel01Icon} className="size-4" />
      </button>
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
  const picked = options.find((o) => String(o.value) === String(value))
  return (
    <Select
      value={value === undefined ? null : String(value)}
      onValueChange={(v) =>
        onChange(options.find((o) => String(o.value) === v)?.value)
      }
    >
      <SelectTrigger size="sm" aria-label="Value" disabled={rows.loading}>
        <SelectValue>
          {rows.loading
            ? "Loading…"
            : (picked?.label ??
              (value === undefined ? "Select…" : `#${value} (not found)`))}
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
    return q.error instanceof ApiError
      ? `Could not count: ${q.error.message}`
      : "Could not count."
  const n = getDottedValue(q.data, audience.count_path)
  if (settled !== json || q.isLoading || typeof n !== "number")
    return "Counting…"
  return `${n.toLocaleString()} ${n === 1 ? "user matches" : "users match"} right now`
}

// Presets come from the bot's schema; saved ones from the panel.
function StartingPoints({
  botId,
  audience,
  current,
  onPick,
}: {
  botId: string
  audience: SchemaAudience
  current: Conditions | null
  onPick: (c: ConditionsDraft) => void
}) {
  const canWrite = useCanWrite()
  const queryClient = useQueryClient()
  const [confirming, setConfirming] = useState<string | null>(null)
  const saved = useQuery({
    queryKey: ["audiences", botId],
    queryFn: () => bots.listAudiences(botId),
  })
  const remove = useMutation({
    mutationFn: (id: string) => bots.deleteAudience(botId, id),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ["audiences", botId] }),
    onError: (e) =>
      toast.add({
        title: "Could not delete the audience",
        description: e instanceof ApiError ? e.message : "Please try again.",
        type: "error",
      }),
    onSettled: () => setConfirming(null),
  })

  const key = (c: Conditions) =>
    JSON.stringify([c.match, c.rules.map((r) => [r.field, r.op, r.value])])
  const active = current && key(current)
  const presets = audience.presets ?? []
  const own = saved.data?.audiences ?? []
  if (!presets.length && !own.length && !saved.isError) return null

  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Start from">
      {presets.map((p) => (
        <button
          key={`preset:${p.title}`}
          type="button"
          className="ton-pill"
          data-active={key(p.conditions) === active}
          onClick={() => onPick(p.conditions)}
        >
          {p.title}
        </button>
      ))}
      {own.map((a) => (
        <span key={a.id} className="inline-flex items-center gap-1">
          <button
            type="button"
            className="ton-pill"
            data-active={key(a.conditions) === active}
            title="Saved audience"
            onClick={() => onPick(a.conditions)}
          >
            ★ <span dir="auto">{a.name}</span>
          </button>
          {canWrite && (
            <button
              type="button"
              className="ton-link text-xs"
              aria-label={
                confirming === a.id
                  ? `Confirm deleting ${a.name}`
                  : `Delete ${a.name}`
              }
              disabled={remove.isPending}
              onBlur={() => setConfirming(null)}
              onClick={() =>
                confirming === a.id ? remove.mutate(a.id) : setConfirming(a.id)
              }
            >
              {confirming === a.id ? (
                "Delete?"
              ) : (
                <HugeiconsIcon icon={Cancel01Icon} className="size-3.5" />
              )}
            </button>
          )}
        </span>
      ))}
      {saved.isError && (
        <span className="text-xs text-[var(--ton-text-2)]">
          Saved audiences could not be loaded.
        </span>
      )}
    </div>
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
      toast.add({ title: "Audience saved", type: "success" })
      setName(null)
      queryClient.invalidateQueries({ queryKey: ["audiences", botId] })
    },
    onError: (e) =>
      toast.add({
        title: "Could not save the audience",
        description: e instanceof ApiError ? e.message : "Please try again.",
        type: "error",
      }),
  })
  if (!canWrite) return null
  if (name === null)
    return (
      <button
        type="button"
        className="ton-link self-start text-sm"
        onClick={() => setName("")}
      >
        Save this audience…
      </button>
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
      <TonButton
        tone="secondary"
        loading={save.isPending}
        disabled={!name.trim() || save.isPending}
        onClick={submit}
      >
        Save
      </TonButton>
    </div>
  )
}
