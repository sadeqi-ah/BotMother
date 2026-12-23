import { useState } from "react"

import { Input } from "@workspace/ui/components/input"
import { Label } from "@workspace/ui/components/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select"
import type { JSONSchemaObject, SchemaProperty } from "@/lib/schema"
import type { ConditionsDraft } from "@/lib/audience"
import { useBotSchema } from "@/lib/botSchema"
import { useRowOptions } from "@/lib/useRowOptions"
import { AudienceBuilder } from "@/components/AudienceBuilder"
import { isoToLocalInput, localInputToIso, parseList } from "@/lib/formFields"
import { Switch } from "@/components/ton/ui"

// SchemaForm renders a flat JSON-Schema object as a form and reports the typed
// values object. It is deliberately structural (invariant I1): the bot validates
// domain meaning. Only string/number/integer/boolean/enum and arrays of enum,
// integer or string are supported; anything else falls back to a raw JSON textarea so no declared
// action is ever unusable.
//
// ponytail: flat objects only — no nested objects/oneOf. Add a recursive
// renderer when a declared input_schema needs nested fields.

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

const SELECT_NONE = "__none__"

function listType(p: SchemaProperty): "integer" | "string" | null {
  const t = p.type === "array" ? p.items?.type : undefined
  return t === "integer" || t === "string" ? t : null
}

function isSupported(p: SchemaProperty, hasAudience: boolean): boolean {
  if (p.type === "object") return p.format === "audience" && hasAudience
  if (p.enum) return true
  if (p.type === "array") return Array.isArray(p.items?.enum) || listType(p) !== null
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
  const allSupported =
    names.length > 0 && names.every((n) => isSupported(props[n]!, hasAudience))

  if (!schema || names.length === 0) {
    return <RawJsonField value={value} onChange={onChange} />
  }
  if (!allSupported) {
    return (
      <div className="flex flex-col gap-2">
        <p className="text-xs text-muted-foreground">
          This form has fields the panel can't render as inputs. Edit the raw
          JSON body directly.
        </p>
        <RawJsonField value={value} onChange={onChange} />
      </div>
    )
  }

  const set = (name: string, v: unknown) => {
    const next = { ...value }
    if (v === undefined || v === "") {
      const p = props[name]
      if (nullOnClear && p?.nullable && p.format !== "secret") next[name] = null
      else delete next[name]
    }
    else next[name] = v
    onChange(next)
  }

  return (
    <div className="flex flex-col gap-4">
      {names.map((name) => {
        const p = props[name]!
        const label = p.title || name
        const req = required.has(name)
        const id = `field-${name}`

        if (p.type === "object") {
          return (
            <div key={name} className="flex flex-col gap-1.5">
              <Label>
                {label}
                {req && <span className="text-destructive"> *</span>}
              </Label>
              {p.description && (
                <p className="text-xs text-muted-foreground">{p.description}</p>
              )}
              <AudienceBuilder
                value={value[name] as ConditionsDraft | undefined}
                onChange={(v) => set(name, v)}
              />
            </div>
          )
        }

        if (p["x-options-from"] && !p.enum) {
          return (
            <OptionsField
              key={name}
              id={id}
              label={label}
              required={req}
              property={p}
              value={value[name]}
              onChange={(v) => set(name, v)}
            />
          )
        }

        // enum -> select
        if (p.enum && p.enum.length > 0) {
          const current =
            value[name] != null ? String(value[name]) : SELECT_NONE
          return (
            <div key={name} className="flex flex-col gap-1.5">
              <Label htmlFor={id}>
                {label}
                {req && <span className="text-destructive"> *</span>}
              </Label>
              <Select
                value={current}
                onValueChange={(v) =>
                  set(name, v === SELECT_NONE ? undefined : v)
                }
              >
                <SelectTrigger id={id} size="sm">
                  <SelectValue placeholder="Select…">
                    {(v) =>
                      v === SELECT_NONE || v == null ? "Select…" : String(v)
                    }
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {!req && <SelectItem value={SELECT_NONE}>—</SelectItem>}
                  {p.enum.map((opt) => (
                    <SelectItem key={opt} value={opt}>
                      {opt}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {p.description && (
                <p className="text-xs text-muted-foreground">{p.description}</p>
              )}
            </div>
          )
        }

        // boolean -> switch row
        if (p.type === "boolean") {
          return (
            <div
              key={name}
              className="flex items-center gap-3 rounded-2xl bg-[var(--ton-hover)] px-3.5 py-3"
            >
              <div className="min-w-0 flex-1">
                <div className="text-[15px] font-medium">{label}</div>
                {p.description && (
                  <div className="text-xs text-[var(--ton-text-2)]">
                    {p.description}
                  </div>
                )}
              </div>
              {/* Off is sent as an explicit false: dropping the key would let the
                  bot fall back to its own default, which may be true. */}
              <Switch
                label={label}
                checked={value[name] === true}
                onChange={(on) => set(name, on)}
              />
            </div>
          )
        }

        // array of enum -> multi-select chips
        if (p.type === "array" && p.items?.enum) {
          const picked = new Set(
            Array.isArray(value[name]) ? (value[name] as string[]) : []
          )
          const toggle = (opt: string) => {
            const next = new Set(picked)
            if (next.has(opt)) next.delete(opt)
            else next.add(opt)
            set(
              name,
              next.size ? p.items!.enum!.filter((o) => next.has(o)) : undefined
            )
          }
          return (
            <div key={name} className="flex flex-col gap-1.5">
              <Label>
                {label}
                {req && <span className="text-destructive"> *</span>}
              </Label>
              <div
                className="flex flex-wrap gap-2"
                role="group"
                aria-label={label}
              >
                {p.items.enum.map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    className="ton-pill"
                    data-active={picked.has(opt)}
                    aria-pressed={picked.has(opt)}
                    onClick={() => toggle(opt)}
                  >
                    {opt}
                  </button>
                ))}
              </div>
              {p.description && (
                <p className="text-xs text-muted-foreground">{p.description}</p>
              )}
            </div>
          )
        }

        // free list of integers / strings
        const list = listType(p)
        if (list) {
          return (
            <ListField
              key={name}
              id={id}
              label={label}
              required={req}
              type={list}
              description={p.description}
              value={value[name]}
              onChange={(v) => set(name, v)}
            />
          )
        }

        // number / integer
        if (p.type === "number" || p.type === "integer") {
          return (
            <div key={name} className="flex flex-col gap-1.5">
              <Label htmlFor={id}>
                {label}
                {req && <span className="text-destructive"> *</span>}
              </Label>
              <Input
                id={id}
                type="number"
                step={p.type === "integer" ? 1 : "any"}
                value={value[name] != null ? String(value[name]) : ""}
                onChange={(e) => {
                  const raw = e.target.value
                  if (raw === "") return set(name, undefined)
                  const num =
                    p.type === "integer" ? parseInt(raw, 10) : parseFloat(raw)
                  set(name, Number.isNaN(num) ? undefined : num)
                }}
              />
              {p.description && (
                <p className="text-xs text-muted-foreground">{p.description}</p>
              )}
            </div>
          )
        }

        // secret -> write-only password input. The stored value never
        // reaches the browser: blank keeps it, typing replaces it, and
        // "Clear" sends null so the panel removes it.
        if (p.format === "secret") {
          // Only stored values have a status: Settings passes secretsSet, a
          // row's own form carries x-secret-set. An action form has neither.
          const stored =
            secretsSet !== undefined || p["x-secret-set"] !== undefined
          const isSet = !!secretsSet?.includes(name) || !!p["x-secret-set"]
          const clearing = value[name] === null
          return (
            <div key={name} className="flex flex-col gap-1.5">
              <div className="flex items-center gap-2">
                <Label htmlFor={id}>
                  {label}
                  {req && <span className="text-destructive"> *</span>}
                </Label>
                {stored && (
                  <span
                    className="ton-tag"
                    data-tone={clearing ? "red" : isSet ? "green" : "blue"}
                  >
                    {clearing ? "Will be cleared" : isSet ? "Set" : "Not set"}
                  </span>
                )}
                {isSet && (
                  <button
                    type="button"
                    className="ton-link ml-auto text-xs"
                    onClick={() => set(name, clearing ? undefined : null)}
                  >
                    {clearing ? "Keep" : "Clear"}
                  </button>
                )}
              </div>
              <Input
                id={id}
                type="password"
                autoComplete="new-password"
                disabled={clearing}
                placeholder={
                  isSet
                    ? "Leave blank to keep the stored value"
                    : "Enter a value"
                }
                value={
                  typeof value[name] === "string" ? (value[name] as string) : ""
                }
                onChange={(e) => set(name, e.target.value)}
              />
              {p.description && (
                <p className="text-xs text-muted-foreground">{p.description}</p>
              )}
            </div>
          )
        }

        if (p.format === "date-time" || p.format === "textarea") {
          return (
            <div key={name} className="flex flex-col gap-1.5">
              <Label htmlFor={id}>
                {label}
                {req && <span className="text-destructive"> *</span>}
              </Label>
              {p.format === "date-time" ? (
                <Input
                  id={id}
                  type="datetime-local"
                  value={isoToLocalInput(value[name])}
                  onChange={(e) =>
                    set(
                      name,
                      localInputToIso(e.target.value) ??
                        (nullOnClear ? null : undefined)
                    )
                  }
                />
              ) : (
                <textarea
                  id={id}
                  dir="auto"
                  rows={4}
                  className="ton-textarea"
                  value={value[name] != null ? String(value[name]) : ""}
                  onChange={(e) => set(name, e.target.value)}
                />
              )}
              {p.description && (
                <p className="text-xs text-muted-foreground">{p.description}</p>
              )}
            </div>
          )
        }

        // string
        return (
          <div key={name} className="flex flex-col gap-1.5">
            <Label htmlFor={id}>
              {label}
              {req && <span className="text-destructive"> *</span>}
            </Label>
            <Input
              id={id}
              type="text"
              value={value[name] != null ? String(value[name]) : ""}
              onChange={(e) => set(name, e.target.value)}
            />
            {p.description && (
              <p className="text-xs text-muted-foreground">{p.description}</p>
            )}
          </div>
        )
      })}
    </div>
  )
}

// OptionsField picks from the rows of another resource by name. When they can't
// be loaded the operator can still type the ids.
function OptionsField({
  id,
  label,
  required,
  property: p,
  value,
  onChange,
}: {
  id: string
  label: string
  required: boolean
  property: SchemaProperty
  value: unknown
  onChange: (v: unknown) => void
}) {
  const many = p.type === "array"
  const type = many ? p.items?.type : p.type
  const { options, loading, failed, truncated } = useRowOptions(
    p["x-options-from"],
    type
  )

  if (failed) {
    const hint = `${p.description ? `${p.description} ` : ""}The list could not be loaded; enter ids instead.`
    if (many)
      return (
        <ListField
          id={id}
          label={label}
          required={required}
          type={type === "integer" ? "integer" : "string"}
          description={hint}
          value={value}
          onChange={onChange}
        />
      )
    return (
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={id}>{label}</Label>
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
        <p className="text-xs text-muted-foreground">{hint}</p>
      </div>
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
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={many ? undefined : id}>
        {label}
        {required && <span className="text-destructive"> *</span>}
      </Label>
      {loading ? (
        <span className="h-8 animate-pulse rounded-xl bg-[var(--ton-divider)]" />
      ) : many ? (
        <div
          className="flex max-h-48 flex-wrap gap-2 overflow-y-auto"
          role="group"
          aria-label={label}
        >
          {all.map((o) => {
            const on = picked.includes(o.value)
            return (
              <button
                key={o.value}
                type="button"
                className="ton-pill"
                data-active={on}
                aria-pressed={on}
                title={`ID ${o.value}`}
                onClick={() =>
                  onChange(
                    on
                      ? picked.filter((v) => v !== o.value)
                      : [...picked, o.value]
                  )
                }
              >
                <span dir="auto">{o.label}</span>
              </button>
            )
          })}
          {all.length === 0 && (
            <span className="text-xs text-muted-foreground">
              Nothing to choose from yet.
            </span>
          )}
        </div>
      ) : (
        <Select
          value={picked.length ? String(picked[0]) : SELECT_NONE}
          onValueChange={(v) =>
            onChange(all.find((o) => String(o.value) === v)?.value)
          }
        >
          <SelectTrigger id={id} size="sm">
            <SelectValue>
              {(v) => all.find((o) => String(o.value) === v)?.label ?? "Select…"}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {!required && <SelectItem value={SELECT_NONE}>—</SelectItem>}
            {all.map((o) => (
              <SelectItem key={o.value} value={String(o.value)}>
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      {(p.description || truncated) && (
        <p className="text-xs text-muted-foreground">
          {p.description}
          {truncated && ` Only the first ${options.length} are listed.`}
        </p>
      )}
    </div>
  )
}

// ListField edits an array as comma-separated text. The text is kept locally so
// a half-typed separator survives; only parsed items are reported.
function ListField({
  id,
  label,
  required,
  type,
  description,
  value,
  onChange,
}: {
  id: string
  label: string
  required: boolean
  type: "integer" | "string"
  description?: string
  value: unknown
  onChange: (v: (number | string)[]) => void
}) {
  const [text, setText] = useState(() =>
    Array.isArray(value) ? value.join(", ") : ""
  )
  const { invalid } = parseList(text, type)
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>
        {label}
        {required && <span className="text-destructive"> *</span>}
      </Label>
      <Input
        id={id}
        type="text"
        placeholder={type === "integer" ? "1, 2, 3" : "one, two"}
        aria-invalid={invalid.length > 0}
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          onChange(parseList(e.target.value, type).items)
        }}
      />
      {invalid.length > 0 && (
        <p className="text-xs text-destructive">
          Not a whole number, will be left out: {invalid.join(", ")}
        </p>
      )}
      {description && (
        <p className="text-xs text-muted-foreground">{description}</p>
      )}
    </div>
  )
}

// RawJsonField is the fallback editor: a textarea validated as JSON on each
// keystroke. It only emits an object up to the parent when the text parses.
function RawJsonField({
  value,
  onChange,
}: {
  value: Record<string, unknown>
  onChange: (v: Record<string, unknown>) => void
}) {
  const [text, setText] = useState(() => JSON.stringify(value, null, 2))
  const [err, setErr] = useState<string | null>(null)

  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor="raw-json">Request body (JSON)</Label>
      <textarea
        id="raw-json"
        value={text}
        spellCheck={false}
        onChange={(e) => {
          const t = e.target.value
          setText(t)
          try {
            const parsed = t.trim() === "" ? {} : JSON.parse(t)
            if (
              parsed &&
              typeof parsed === "object" &&
              !Array.isArray(parsed)
            ) {
              setErr(null)
              onChange(parsed as Record<string, unknown>)
            } else {
              setErr("Body must be a JSON object.")
            }
          } catch {
            setErr("Invalid JSON.")
          }
        }}
        rows={8}
        className="ton-textarea rounded-md border border-border bg-card px-3 py-2 font-mono text-xs focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none"
      />
      {err && <p className="text-xs text-destructive">{err}</p>}
    </div>
  )
}
