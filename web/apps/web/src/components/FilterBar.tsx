import { useEffect, useState } from "react"
import { HugeiconsIcon } from "@hugeicons/react"
import { Search01Icon, Cancel01Icon } from "@hugeicons/core-free-icons"

import { Input } from "@workspace/ui/components/input"
import { Button } from "@workspace/ui/components/button"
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

export function FilterBar({ filters, values, onChange, onClear }: FilterBarProps) {
  if (!filters || filters.length === 0) return null

  const hasActiveFilters = Object.values(values).some((v) => v !== "")

  return (
    <div className="flex flex-wrap items-center gap-3 py-2">
      {filters.map((f) => {
        if (f.options && f.options.length > 0) {
          const current = values[f.param] ? values[f.param] : ALL
          return (
            <div key={f.param} className="flex items-center gap-2">
              <label htmlFor={`filter-${f.param}`} className="text-xs text-muted-foreground">
                {f.title}
              </label>
              <Select
                value={current}
                onValueChange={(v) => onChange(f.param, v === ALL ? "" : String(v))}
              >
                <SelectTrigger id={`filter-${f.param}`} size="sm" className="min-w-36 text-xs">
                  <SelectValue placeholder={`All ${f.title}`}>
                    {(v) => (v === ALL || v == null ? `All ${f.title}` : String(v))}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>All {f.title}</SelectItem>
                  {f.options.map((opt) => (
                    <SelectItem key={opt} value={opt}>
                      {opt}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )
        }

        // type="string" -> search input with debounce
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
        <Button variant="ghost" size="sm" onClick={onClear} className="h-8 px-2 text-xs text-muted-foreground hover:text-foreground">
          <HugeiconsIcon icon={Cancel01Icon} className="size-3.5" data-icon="inline-start" />
          Clear filters
        </Button>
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

  useEffect(() => {
    setLocalVal(value)
  }, [value])

  useEffect(() => {
    const handler = setTimeout(() => {
      if (localVal !== value) {
        onChange(param, localVal)
      }
    }, 250)
    return () => clearTimeout(handler)
  }, [localVal, param, value, onChange])

  return (
    <div className="relative w-48">
      <HugeiconsIcon
        icon={Search01Icon}
        className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
      />
      <Input
        placeholder={title}
        value={localVal}
        onChange={(e) => setLocalVal(e.target.value)}
        className="h-8 pl-8 text-xs"
      />
    </div>
  )
}
