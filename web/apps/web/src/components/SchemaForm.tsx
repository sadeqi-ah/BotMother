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
import { Switch } from "@/components/ton/ui"

// SchemaForm renders a flat JSON-Schema object as a form and reports the typed
// values object. It is deliberately structural (invariant I1): the bot validates
// domain meaning. Only string/number/integer/boolean/enum/array-of-enum are
// supported; anything else falls back to a raw JSON textarea so no declared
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
}

const SELECT_NONE = "__none__"

function isSupported(p: SchemaProperty): boolean {
  if (p.enum) return true
  if (p.type === "array") return Array.isArray(p.items?.enum)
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
}: SchemaFormProps) {
  const props = schema?.properties ?? {}
  const names = Object.keys(props)
  const required = new Set(schema?.required ?? [])

  // If the schema is absent or has any unsupported field, render a raw JSON
  // editor so the operator can still submit exactly what the bot expects.
  const allSupported =
    names.length > 0 && names.every((n) => isSupported(props[n]!))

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
    if (v === undefined || v === "") delete next[name]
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
          // secretsSet is only passed for stored config (Settings); an action
          // form has nothing stored, so it shows no status.
          const stored = secretsSet !== undefined
          const isSet = !!secretsSet?.includes(name)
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
