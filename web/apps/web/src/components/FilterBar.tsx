import { useEffect, useState } from "react"
import { HugeiconsIcon } from "@hugeicons/react"
import { Search01Icon } from "@hugeicons/core-free-icons"

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select"
import {
  completeConditions,
  parseConditions,
  type ConditionsDraft,
} from "@/lib/audience"
import { useBotSchema } from "@/lib/botSchema"
import type { SchemaFilter } from "@/lib/schema"
import { useRowOptions } from "@/lib/useRowOptions"
import { AudienceBuilder } from "@/components/AudienceBuilder"
import { TonButton, TonDialog } from "@/components/ton/ui"

interface FilterBarProps {
  filters: SchemaFilter[]
  values: Record<string, string>
  onChange: (param: string, value: string) => void
  onClear: () => void
}

// Sentinel for the "All" option. base-ui Select treats "" as no selection, so
// we map the cleared state to this value and translate it back to "" on change.
const ALL = "__all__"

// FilterBar renders schema filters as TON pills ("Status: All") and a search
// field for free-text filters. Purely schema-driven (I10).
export function FilterBar({ filters, values, onChange, onClear }: FilterBarProps) {
  if (!filters || filters.length === 0) return null

  const hasActiveFilters = Object.values(values).some((v) => v !== "")

  return (
    <div className="flex flex-wrap items-center gap-2">
      {filters.map((f) => {
        if (f.type === "audience") {
          return (
            <AudienceFilter
              key={f.param}
              title={f.title}
              value={values[f.param] ?? ""}
              onChange={(v) => onChange(f.param, v)}
            />
          )
        }

        if (f.type === "date")
          return (
            <DateFilter
              key={f.param}
              title={f.title}
              value={values[f.param] ?? ""}
              onChange={(v) => onChange(f.param, v)}
            />
          )

        if (f.type === "select" && f["x-options-from"])
          return (
            <RowSelectFilter
              key={f.param}
              filter={f}
              value={values[f.param] ?? ""}
              onChange={onChange}
            />
          )

        if (f.options && f.options.length > 0) {
          const set = !!values[f.param]
          return (
            <Select
              key={f.param}
              value={set ? values[f.param] : ALL}
              onValueChange={(v) => onChange(f.param, v === ALL ? "" : String(v))}
            >
              <SelectTrigger className="ton-pill" data-active={set} aria-label={f.title}>
                <SelectValue>
                  {(v) => `${f.title}: ${v === ALL || v == null ? "All" : String(v)}`}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All</SelectItem>
                {f.options.map((opt) => (
                  <SelectItem key={opt} value={opt}>
                    {opt}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )
        }

        return (
          <DebouncedSearchInput
            key={f.param}
            param={f.param}
            title={f.title}
            value={values[f.param] ?? ""}
            onChange={onChange}
          />
        )
      })}

      {hasActiveFilters && (
        <button type="button" onClick={onClear} className="ton-link">
          Clear filters
        </button>
      )}
    </div>
  )
}

// AudienceFilter edits conditions in a dialog and applies them as JSON. An
// unfinished rule can't be applied: leaving it out would show too many rows.
function AudienceFilter({
  title,
  value,
  onChange,
}: {
  title: string
  value: string
  onChange: (value: string) => void
}) {
  const fields = useBotSchema()?.schema.audience?.fields
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<ConditionsDraft>()
  if (!fields) return null
  const count = parseConditions(value)?.rules.length ?? 0
  const complete = completeConditions(draft, fields)
  return (
    <>
      <button
        type="button"
        className="ton-pill"
        data-active={count > 0}
        onClick={() => {
          setDraft(parseConditions(value))
          setOpen(true)
        }}
      >
        {title}:{" "}
        {count === 0 ? "All" : `${count} condition${count === 1 ? "" : "s"}`}
      </button>
      <TonDialog
        open={open}
        onOpenChange={setOpen}
        closable
        title={title}
        description="Show only the users matching these conditions."
        footer={
          <>
            <TonButton
              tone="ghost"
              onClick={() => {
                onChange("")
                setOpen(false)
              }}
            >
              Show all
            </TonButton>
            <TonButton
              tone="primary"
              disabled={!complete}
              onClick={() => {
                onChange(JSON.stringify(complete))
                setOpen(false)
              }}
            >
              Apply
            </TonButton>
          </>
        }
      >
        <AudienceBuilder value={draft} onChange={setDraft} />
      </TonDialog>
    </>
  )
}

// RowSelectFilter offers the rows of another resource by name. If they can't be
// loaded, the value can still be typed.
function RowSelectFilter({
  filter: f,
  value,
  onChange,
}: {
  filter: SchemaFilter
  value: string
  onChange: (param: string, value: string) => void
}) {
  const { options, failed } = useRowOptions(f["x-options-from"], "string")
  if (failed)
    return (
      <DebouncedSearchInput
        param={f.param}
        title={f.title}
        value={value}
        onChange={onChange}
      />
    )
  const label = (v: unknown) =>
    v === ALL || v == null
      ? "All"
      : (options.find((o) => o.value === v)?.label ?? String(v))
  return (
    <Select
      value={value || ALL}
      onValueChange={(v) => onChange(f.param, v === ALL ? "" : String(v))}
    >
      <SelectTrigger
        className="ton-pill"
        data-active={!!value}
        aria-label={f.title}
      >
        <SelectValue>{(v) => `${f.title}: ${label(v)}`}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>All</SelectItem>
        {options.map((o) => (
          <SelectItem key={o.value} value={String(o.value)}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

// DateFilter keeps what is being typed to itself until it is a real date:
// typing the year 2026 passes through 0002, 0020 and 0202.
function DateFilter({
  title,
  value,
  onChange,
}: {
  title: string
  value: string
  onChange: (value: string) => void
}) {
  const [local, setLocal] = useState(value)
  const [seen, setSeen] = useState(value)
  if (value !== seen) {
    setSeen(value)
    setLocal(value)
  }
  return (
    <label className="ton-pill" data-active={!!value}>
      {title}:
      <input
        type="date"
        className="bg-transparent outline-none"
        min="2000-01-01"
        max="2099-12-31"
        value={local}
        onChange={(e) => {
          setLocal(e.target.value)
          if (e.target.validity.valid && e.target.value !== value)
            onChange(e.target.value)
        }}
      />
    </label>
  )
}

function DebouncedSearchInput({
  param,
  title,
  value,
  onChange,
}: {
  param: string
  title: string
  value: string
  onChange: (param: string, value: string) => void
}) {
  const [localVal, setLocalVal] = useState(value)
  // Adopt an outside change of `value` (e.g. a cleared filter) during render
  // rather than in an effect, which would paint the stale text first.
  const [seen, setSeen] = useState(value)
  if (value !== seen) {
    setSeen(value)
    setLocalVal(value)
  }

  useEffect(() => {
    const handler = setTimeout(() => {
      if (localVal !== value) {
        onChange(param, localVal)
      }
    }, 250)
    return () => clearTimeout(handler)
  }, [localVal, param, value, onChange])

  return (
    <label className="ton-search w-60">
      <input
        placeholder={
          /^search\b/i.test(title) ? title : `Search ${title.toLowerCase()}`
        }
        value={localVal}
        onChange={(e) => setLocalVal(e.target.value)}
        aria-label={title}
      />
      <HugeiconsIcon icon={Search01Icon} className="size-[18px] shrink-0" />
    </label>
  )
}
