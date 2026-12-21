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
import type { SchemaFilter } from "@/lib/schema"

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
        placeholder={`Search ${title.toLowerCase()}`}
        value={localVal}
        onChange={(e) => setLocalVal(e.target.value)}
        aria-label={title}
      />
      <HugeiconsIcon icon={Search01Icon} className="size-[18px] shrink-0" />
    </label>
  )
}
