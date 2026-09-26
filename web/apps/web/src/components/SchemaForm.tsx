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
}

const SELECT_NONE = "__none__"

function isSupported(p: SchemaProperty): boolean {
  if (p.enum) return true
  if (p.type === "array") return Array.isArray(p.items?.enum)
  return p.type === "string" || p.type === "number" || p.type === "integer" || p.type === "boolean"
}

export function SchemaForm({ schema, value, onChange }: SchemaFormProps) {
  const props = schema?.properties ?? {}
  const names = Object.keys(props)
  const required = new Set(schema?.required ?? [])

  // If the schema is absent or has any unsupported field, render a raw JSON
  // editor so the operator can still submit exactly what the bot expects.
  const allSupported = names.length > 0 && names.every((n) => isSupported(props[n]!))

  if (!schema || names.length === 0) {
    return <RawJsonField value={value} onChange={onChange} />
  }
  if (!allSupported) {
    return (
      <div className="flex flex-col gap-2">
        <p className="text-xs text-muted-foreground">
          This form has fields the panel can't render as inputs. Edit the raw JSON body directly.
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
          const current = value[name] != null ? String(value[name]) : SELECT_NONE
          return (
            <div key={name} className="flex flex-col gap-1.5">
              <Label htmlFor={id}>
                {label}
                {req && <span className="text-destructive"> *</span>}
              </Label>
              <Select
                value={current}
                onValueChange={(v) => set(name, v === SELECT_NONE ? undefined : v)}
              >
                <SelectTrigger id={id} size="sm">
                  <SelectValue placeholder="Select…">
                    {(v) => (v === SELECT_NONE || v == null ? "Select…" : String(v))}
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
              {p.description && <p className="text-xs text-muted-foreground">{p.description}</p>}
            </div>
          )
        }

        // boolean -> checkbox
        if (p.type === "boolean") {
          return (
            <label key={name} htmlFor={id} className="flex items-center gap-2 text-sm">
              <input
                id={id}
                type="checkbox"
                checked={!!value[name]}
                onChange={(e) => set(name, e.target.checked ? true : undefined)}
                className="size-4 accent-primary"
              />
              {label}
              {p.description && <span className="text-xs text-muted-foreground">— {p.description}</span>}
            </label>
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
                  const num = p.type === "integer" ? parseInt(raw, 10) : parseFloat(raw)
                  set(name, Number.isNaN(num) ? undefined : num)
                }}
              />
              {p.description && <p className="text-xs text-muted-foreground">{p.description}</p>}
            </div>
          )
        }

        // string (secret format -> password input)
        return (
          <div key={name} className="flex flex-col gap-1.5">
            <Label htmlFor={id}>
              {label}
              {req && <span className="text-destructive"> *</span>}
            </Label>
            <Input
              id={id}
              type={p.format === "secret" ? "password" : "text"}
              value={value[name] != null ? String(value[name]) : ""}
              onChange={(e) => set(name, e.target.value)}
            />
            {p.description && <p className="text-xs text-muted-foreground">{p.description}</p>}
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
            if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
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
        className="rounded-md border border-border bg-card px-3 py-2 font-mono text-xs focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none"
      />
      {err && <p className="text-xs text-destructive">{err}</p>}
    </div>
  )
}
