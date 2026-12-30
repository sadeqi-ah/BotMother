import { useState, type ReactNode } from "react"

import { Badge } from "@workspace/ui/components/badge"
import { Combobox } from "@workspace/ui/components/combobox"
import { DateTimePicker } from "@workspace/ui/components/date-time-picker"
import {
  Field,
  FieldAction,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldHeader,
  FieldLabel,
} from "@workspace/ui/components/field"
import { Input } from "@workspace/ui/components/input"
import { NumberInput } from "@workspace/ui/components/number-input"
import { PasswordInput } from "@workspace/ui/components/password-input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { Switch } from "@workspace/ui/components/switch"
import { TagInput } from "@workspace/ui/components/tag-input"
import { Textarea } from "@workspace/ui/components/textarea"
import {
  ToggleGroup,
  ToggleGroupItem,
} from "@workspace/ui/components/toggle-group"
import { latinDigits } from "@workspace/ui/lib/digits"

import type { ConditionsDraft } from "@/lib/audience"
import { useBotSchema } from "@/lib/botSchema"
import { parseDateTime, parseList } from "@/lib/formFields"
import type { JSONSchemaObject, SchemaProperty } from "@/lib/schema"
import { useRowOptions } from "@/lib/useRowOptions"
import { AudienceBuilder } from "@/components/AudienceBuilder"

// SchemaForm renders a flat JSON-Schema object as a form and reports the typed
// values object. It is deliberately structural (invariant I1): the bot validates
// domain meaning. Only string/number/integer/boolean/enum and arrays of enum,
// integer or string are supported; anything else falls back to a raw JSON textarea so no declared
// action is ever unusable.
//
// ponytail: flat objects only — no nested objects/oneOf. Add a recursive
// renderer when a declared input_schema needs nested fields.

/** The form shows the number that is stored, however small. */
const NO_ROUNDING = { maximumFractionDigits: 20 }

interface SchemaFormProps {
  schema?: JSONSchemaObject
  value: Record<string, unknown>
  onChange: (value: Record<string, unknown>) => void
  /** Secret fields that hold a stored value. The panel never sends secret
   * values to the browser, so a blank secret input means "keep it". */
  secretsSet?: string[]
  /** Editing a stored row: clearing a date or a nullable field sends null ("remove it"), because an
   * absent key means "leave as is". */
  nullOnClear?: boolean
}

const NONE = "__none__"
// As this browser writes the time, though the panel itself is in English.
const hourCycle = new Intl.DateTimeFormat(undefined, {
  hour: "numeric",
}).resolvedOptions().hour12
  ? "h12"
  : "h23"
/** More choices than this are searched instead of all shown. */
const FEW = 12

function listType(p: SchemaProperty): "integer" | "string" | null {
  const t = p.type === "array" ? p.items?.type : undefined
  return t === "integer" || t === "string" ? t : null
}

function isSupported(p: SchemaProperty, hasAudience: boolean): boolean {
  if (p.type === "object") return p.format === "audience" && hasAudience
  if (p.enum) return true
  if (p.type === "array")
    return Array.isArray(p.items?.enum) || listType(p) !== null
  return (
    p.type === "string" ||
    p.type === "number" ||
    p.type === "integer" ||
    p.type === "boolean"
  )
}

export function SchemaForm({
  schema,
  value,
  onChange,
  secretsSet,
  nullOnClear,
}: SchemaFormProps) {
  const hasAudience = !!useBotSchema()?.schema.audience
  const props = schema?.properties ?? {}
  const names = Object.keys(props)
  const required = new Set(schema?.required ?? [])

  // If the schema is absent or has any unsupported field, render a raw JSON
  // editor so the operator can still submit exactly what the bot expects.
  if (names.length === 0)
    return <RawJsonField value={value} onChange={onChange} />
  if (!names.every((n) => isSupported(props[n]!, hasAudience)))
    return (
      <RawJsonField
        value={value}
        onChange={onChange}
        hint="This form has fields the panel can't show as inputs, so write the JSON body yourself."
      />
    )

  const set = (name: string, v: unknown) => {
    const next = { ...value }
    if (v === undefined || v === "") {
      const p = props[name]
      if (nullOnClear && p?.nullable && p.format !== "secret") next[name] = null
      else delete next[name]
    } else next[name] = v
    onChange(next)
  }

  return (
    <FieldGroup>
      {names.map((name) => (
        <PropertyField
          key={name}
          name={name}
          property={props[name]!}
          required={required.has(name)}
          value={value[name]}
          onChange={(v) => set(name, v)}
          // Only stored values have a status: Settings passes secretsSet, a
          // row's own form carries x-secret-set. An action form has neither.
          secret={
            secretsSet !== undefined ||
            props[name]!["x-secret-set"] !== undefined
              ? !!secretsSet?.includes(name) || !!props[name]!["x-secret-set"]
              : undefined
          }
          clearedDate={nullOnClear ? null : undefined}
        />
      ))}
    </FieldGroup>
  )
}

interface ControlProps {
  id: string
  label: string
  required: boolean
  hint?: string
  value: unknown
  onChange: (v: unknown) => void
}

function Label({
  label,
  required,
  ...props
}: React.ComponentProps<typeof FieldLabel> & {
  label: string
  required: boolean
}) {
  return (
    <FieldLabel dir="auto" {...props}>
      {label}
      {required && <span className="text-danger"> *</span>}
    </FieldLabel>
  )
}

/** A label above a control and a hint below it. */
function Labelled({
  id,
  label,
  required,
  hint,
  error,
  children,
}: {
  id: string
  label: string
  required: boolean
  hint?: string
  error?: ReactNode
  children: ReactNode
}) {
  return (
    <Field>
      <Label
        id={`${id}-label`}
        htmlFor={id}
        label={label}
        required={required}
      />
      {children}
      <FieldError>{error}</FieldError>
      {hint && (
        <FieldDescription id={`${id}-hint`} dir="auto">
          {hint}
        </FieldDescription>
      )}
    </Field>
  )
}

function PropertyField({
  name,
  property: p,
  required,
  value,
  onChange,
  secret,
  clearedDate,
}: {
  name: string
  property: SchemaProperty
  required: boolean
  value: unknown
  onChange: (v: unknown) => void
  /** Whether a value is stored; undefined where nobody can know. */
  secret?: boolean
  clearedDate: null | undefined
}) {
  const id = `field-${name}`
  const label = p.title || name
  const hint = p.description
  const common = { id, label, required, hint }
  const text = value != null ? String(value) : ""
  const described = hint ? `${id}-hint` : undefined

  if (p.type === "object")
    return (
      <Labelled {...common}>
        <AudienceBuilder
          value={value as ConditionsDraft | undefined}
          onChange={onChange}
        />
      </Labelled>
    )

  if (p["x-options-from"] && !p.enum)
    return (
      <OptionsField
        {...common}
        property={p}
        value={value}
        onChange={onChange}
      />
    )

  if (p.enum && p.enum.length > 0)
    return (
      <Labelled {...common}>
        <Select
          value={text}
          onValueChange={(v) => onChange(v === NONE ? undefined : v)}
        >
          <SelectTrigger id={id} aria-describedby={described}>
            <SelectValue placeholder="Select…" />
          </SelectTrigger>
          <SelectContent>
            {!required && <SelectItem value={NONE}>None</SelectItem>}
            {p.enum.map((option) => (
              <SelectItem key={option} value={option}>
                {option}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Labelled>
    )

  if (p.type === "boolean")
    return (
      <Field orientation="horizontal" className="px-4">
        <FieldContent>
          <Label htmlFor={id} label={label} required={false} />
          {hint && (
            <FieldDescription id={described} dir="auto">
              {hint}
            </FieldDescription>
          )}
        </FieldContent>
        {/* Off is sent as an explicit false: dropping the key would let the
            bot fall back to its own default, which may be true. */}
        <Switch
          id={id}
          aria-describedby={described}
          checked={value === true}
          onCheckedChange={onChange}
        />
      </Field>
    )

  if (p.type === "array" && p.items?.enum) {
    const options = p.items.enum
    return (
      <Labelled {...common}>
        <ToggleGroup
          type="multiple"
          size="sm"
          aria-labelledby={`${id}-label`}
          value={Array.isArray(value) ? (value as string[]) : []}
          onValueChange={(next) =>
            onChange(
              next.length ? options.filter((o) => next.includes(o)) : undefined
            )
          }
        >
          {options.map((option) => (
            <ToggleGroupItem key={option} value={option}>
              {option}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </Labelled>
    )
  }

  const list = listType(p)
  if (list)
    return (
      <ListField {...common} type={list} value={value} onChange={onChange} />
    )

  if (p.type === "number" || p.type === "integer")
    return (
      <Labelled {...common}>
        <NumberInput
          id={id}
          className="w-full"
          aria-describedby={described}
          value={typeof value === "number" ? value : null}
          formatValue={(n) => n.toLocaleString(undefined, NO_ROUNDING)}
          onValueChange={(n) =>
            onChange(
              n === null ? undefined : p.type === "integer" ? Math.trunc(n) : n
            )
          }
        />
      </Labelled>
    )

  if (p.format === "secret") {
    // Write-only: blank keeps the stored value, typing replaces it, and
    // "Clear" sends null so the panel removes it.
    const clearing = value === null
    return (
      <Field>
        <FieldHeader>
          <Label
            htmlFor={id}
            label={label}
            required={required}
            className="me-auto"
          />
          {secret !== undefined && (
            <Badge
              size="sm"
              variant={
                clearing ? "destructive" : secret ? "success" : "secondary"
              }
            >
              {clearing ? "Will be cleared" : secret ? "Set" : "Not set"}
            </Badge>
          )}
          {secret && (
            <FieldAction onClick={() => onChange(clearing ? undefined : null)}>
              {clearing ? "Keep" : "Clear"}
            </FieldAction>
          )}
        </FieldHeader>
        <PasswordInput
          id={id}
          autoComplete="new-password"
          disabled={clearing}
          aria-describedby={described}
          placeholder={
            secret ? "Leave blank to keep the stored value" : "Enter a value"
          }
          value={typeof value === "string" ? value : ""}
          onChange={(e) => onChange(e.target.value)}
        />
        {hint && (
          <FieldDescription id={described} dir="auto">
            {hint}
          </FieldDescription>
        )}
      </Field>
    )
  }

  if (p.format === "date-time")
    return (
      <Labelled {...common}>
        <DateTimePicker
          id={id}
          aria-describedby={described}
          value={parseDateTime(value)}
          onValueChange={(next) => onChange(next?.toISOString() ?? clearedDate)}
          hourCycle={hourCycle}
          title={label}
        />
      </Labelled>
    )

  return (
    <Labelled {...common}>
      {p.format === "textarea" ? (
        <Textarea
          id={id}
          dir="auto"
          aria-describedby={described}
          value={text}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <Input
          id={id}
          dir="auto"
          aria-describedby={described}
          value={text}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </Labelled>
  )
}

// OptionsField picks from the rows of another resource by name. When they can't
// be loaded the operator can still type the ids.
function OptionsField({
  property: p,
  hint,
  value,
  onChange,
  ...common
}: ControlProps & { property: SchemaProperty }) {
  const { id } = common
  const many = p.type === "array"
  const type = many ? p.items?.type : p.type
  const { options, loading, failed, truncated } = useRowOptions(
    p["x-options-from"],
    type
  )

  if (failed) {
    const typed = [hint, "The list could not be loaded; enter ids instead."]
      .filter(Boolean)
      .join(" ")
    if (many)
      return (
        <ListField
          {...common}
          hint={typed}
          type={type === "integer" ? "integer" : "string"}
          value={value}
          onChange={onChange}
        />
      )
    return (
      <Labelled {...common} hint={typed}>
        <Input
          id={id}
          type={type === "string" ? "text" : "number"}
          value={value != null ? String(value) : ""}
          onChange={(e) =>
            onChange(
              e.target.value === "" || type === "string"
                ? e.target.value
                : Number(e.target.value)
            )
          }
        />
      </Labelled>
    )
  }

  const picked = (
    many ? (Array.isArray(value) ? value : []) : value == null ? [] : [value]
  ) as (string | number)[]
  // An id the list doesn't have stays visible, so it can be seen and removed.
  const all = [
    ...options,
    ...(loading
      ? []
      : picked
          .filter((v) => !options.some((o) => o.value === v))
          .map((v) => ({ value: v, label: `#${v} (not found)` }))),
  ]
  const valueOf = (key: string | null) =>
    all.find((o) => String(o.value) === key)?.value
  const search = all.map((o) => ({
    value: String(o.value),
    label: o.label,
    keywords: [String(o.value)],
    detail: `#${o.value}`,
  }))
  const shown =
    all.length > FEW ? all.filter((o) => picked.includes(o.value)) : all

  return (
    <Labelled
      {...common}
      hint={
        [hint, truncated && `Only the first ${options.length} are listed.`]
          .filter(Boolean)
          .join(" ") || undefined
      }
    >
      {loading ? (
        <Skeleton className="h-12 w-full rounded-full" />
      ) : many ? (
        <>
          {all.length > FEW && (
            <Combobox
              id={id}
              placeholder="Search to add"
              options={search.filter(
                (o) => !picked.includes(valueOf(o.value)!)
              )}
              value={null}
              onValueChange={(key) => {
                const v = valueOf(key)
                if (v !== undefined) onChange([...picked, v])
              }}
            />
          )}
          {shown.length > 0 && (
            <ToggleGroup
              type="multiple"
              size="sm"
              aria-labelledby={`${id}-label`}
              value={picked.map(String)}
              onValueChange={(keys) => onChange(keys.map((k) => valueOf(k)!))}
            >
              {shown.map((o) => (
                <ToggleGroupItem
                  key={o.value}
                  value={String(o.value)}
                  title={`ID ${o.value}`}
                >
                  <span dir="auto">{o.label}</span>
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          )}
          {all.length === 0 && (
            <FieldDescription>Nothing to choose from yet.</FieldDescription>
          )}
        </>
      ) : (
        <Combobox
          id={id}
          placeholder="Search or choose"
          options={search}
          value={picked.length ? String(picked[0]) : null}
          onValueChange={(key) => onChange(valueOf(key))}
        />
      )}
    </Labelled>
  )
}

// ListField edits an array as tags. What is typed stays, also when it is not a
// whole number, but only parsed items are reported.
function ListField({
  type,
  value,
  onChange,
  ...common
}: ControlProps & { type: "integer" | "string" }) {
  const [tags, setTags] = useState<string[]>(() =>
    Array.isArray(value) ? value.map(String) : []
  )
  const { invalid } = parseList(tags.join(","), type)
  return (
    <Labelled
      {...common}
      error={
        invalid.length > 0 &&
        `Not a whole number, will be left out: ${invalid.join(", ")}`
      }
    >
      <TagInput
        id={common.id}
        placeholder={type === "integer" ? "1, 2, 3" : "one, two"}
        aria-invalid={invalid.length > 0 || undefined}
        aria-describedby={common.hint ? `${common.id}-hint` : undefined}
        isValid={(tag) => !invalid.includes(tag)}
        value={tags}
        onValueChange={(next) => {
          // A list of numbers may also be pasted with spaces between them.
          const split =
            type === "integer"
              ? next.flatMap((t) => latinDigits(t).split(/\s+/))
              : next
          setTags([...new Set(split)])
          onChange(parseList(split.join(","), type).items)
        }}
      />
    </Labelled>
  )
}

// RawJsonField is the fallback editor: a textarea validated as JSON on each
// keystroke. It only emits an object up to the parent when the text parses.
function RawJsonField({
  value,
  onChange,
  hint,
}: {
  value: Record<string, unknown>
  onChange: (v: Record<string, unknown>) => void
  hint?: string
}) {
  const [text, setText] = useState(() => JSON.stringify(value, null, 2))
  const [err, setErr] = useState<string | null>(null)

  const read = (t: string) => {
    setText(t)
    try {
      const parsed = t.trim() === "" ? {} : JSON.parse(t)
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        setErr(null)
        onChange(parsed as Record<string, unknown>)
      } else setErr("Body must be a JSON object.")
    } catch {
      setErr("Invalid JSON.")
    }
  }

  return (
    <Labelled
      id="raw-json"
      label="Request body (JSON)"
      required={false}
      hint={hint}
      error={err}
    >
      <Textarea
        id="raw-json"
        dir="ltr"
        value={text}
        rows={8}
        spellCheck={false}
        aria-invalid={!!err || undefined}
        className="font-mono"
        onChange={(e) => read(e.target.value)}
      />
    </Labelled>
  )
}
