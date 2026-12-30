import { useEffect, useState } from "react"
import { HugeiconsIcon } from "@hugeicons/react"
import { ArrowDown01Icon, Search01Icon } from "@hugeicons/core-free-icons"

import { Button } from "@workspace/ui/components/button"
import { Calendar } from "@workspace/ui/components/calendar"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@workspace/ui/components/input-group"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@workspace/ui/components/popover"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select"
import { toIsoDay } from "@workspace/ui/lib/dates"

import {
  completeConditions,
  parseConditions,
  type ConditionsDraft,
} from "@/lib/audience"
import { useBotSchema } from "@/lib/botSchema"
import type { SchemaFilter } from "@/lib/schema"
import { plural } from "@/lib/text"
import { useRowOptions } from "@/lib/useRowOptions"
import { AudienceBuilder } from "@/components/AudienceBuilder"
import { FormDialog } from "@/components/page"

interface FilterBarProps {
  filters: SchemaFilter[]
  values: Record<string, string>
  onChange: (param: string, value: string) => void
  onClear: () => void
}

// The value of the "All" option: a Select item can't have an empty one.
const ALL = "__all__"

// FilterBar renders the filters of a schema: a small control for each choice
// and a search field for free text. Purely schema-driven (I10).
export function FilterBar({
  filters,
  values,
  onChange,
  onClear,
}: FilterBarProps) {
  if (!filters || filters.length === 0) return null

  const hasActiveFilters = Object.values(values).some((v) => v !== "")

  return (
    <>
      {filters.map((f) => {
        const props = {
          title: f.title,
          value: values[f.param] ?? "",
          onChange: (v: string) => onChange(f.param, v),
        }
        if (f.type === "audience")
          return <AudienceFilter key={f.param} {...props} />
        if (f.type === "date") return <DateFilter key={f.param} {...props} />
        if (f.type === "select" && f["x-options-from"])
          return (
            <RowFilter key={f.param} from={f["x-options-from"]} {...props} />
          )
        if (f.options && f.options.length > 0)
          return (
            <OptionFilter
              key={f.param}
              options={f.options.map((o) => ({ value: o, label: o }))}
              {...props}
            />
          )
        return <SearchFilter key={f.param} {...props} />
      })}

      {hasActiveFilters && (
        <Button size="sm" variant="ghost" onClick={onClear}>
          Clear filters
        </Button>
      )}
    </>
  )
}

interface FilterProps {
  title: string
  value: string
  onChange: (value: string) => void
}

function OptionFilter({
  title,
  value,
  onChange,
  options,
}: FilterProps & { options: { value: string; label: string }[] }) {
  const label = value
    ? (options.find((o) => o.value === value)?.label ?? value)
    : "All"
  return (
    <Select
      value={value || ALL}
      onValueChange={(v) => onChange(v === ALL ? "" : v)}
    >
      <SelectTrigger size="sm" aria-label={title} className="max-w-full">
        <SelectValue>{`${title}: ${label}`}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>All</SelectItem>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

// RowFilter offers the rows of another resource by name. If they can't be
// loaded, the value can still be typed.
function RowFilter({
  from,
  ...props
}: FilterProps & { from: SchemaFilter["x-options-from"] }) {
  const { options, failed } = useRowOptions(from, "string")
  if (failed) return <SearchFilter {...props} />
  return (
    <OptionFilter
      {...props}
      options={options.map((o) => ({ value: String(o.value), label: o.label }))}
    />
  )
}

// AudienceFilter edits conditions in a dialog and applies them as JSON. An
// unfinished rule can't be applied: leaving it out would show too many rows.
function AudienceFilter({ title, value, onChange }: FilterProps) {
  const fields = useBotSchema()?.schema.audience?.fields
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<ConditionsDraft>()
  if (!fields) return null
  const count = parseConditions(value)?.rules.length ?? 0
  const complete = completeConditions(draft, fields)
  const apply = (next: string) => {
    onChange(next)
    setOpen(false)
  }
  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        onClick={() => {
          setDraft(parseConditions(value))
          setOpen(true)
        }}
      >
        {title}: {count === 0 ? "All" : plural(count, "condition")}
      </Button>
      <FormDialog
        open={open}
        onOpenChange={setOpen}
        className="sm:max-w-160"
        title={title}
        description="Show only the users matching these conditions."
        footer={
          <>
            <Button variant="secondary" onClick={() => apply("")}>
              Show all
            </Button>
            <Button
              disabled={!complete}
              onClick={() => apply(JSON.stringify(complete))}
            >
              Apply
            </Button>
          </>
        }
      >
        <AudienceBuilder value={draft} onChange={setDraft} />
      </FormDialog>
    </>
  )
}

/** The value is a day, such as 2026-12-24. */
function DateFilter({ title, value, onChange }: FilterProps) {
  const [open, setOpen] = useState(false)
  // Without the time it would be read as UTC, which is another day for some.
  const day = value ? new Date(`${value}T00:00`) : null
  const pick = (next: string) => {
    onChange(next)
    setOpen(false)
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button size="sm" variant="secondary">
          {title}:{" "}
          {day
            ? day.toLocaleDateString(undefined, {
                year: "numeric",
                month: "short",
                day: "numeric",
              })
            : "Any"}
          <HugeiconsIcon icon={ArrowDown01Icon} strokeWidth={2} />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" aria-label={title}>
        <Calendar
          value={day}
          defaultMonth={day ?? undefined}
          onValueChange={(next) => pick(next ? toIsoDay(next) : "")}
        />
        {day && (
          <Button size="sm" variant="ghost" onClick={() => pick("")}>
            Any day
          </Button>
        )}
      </PopoverContent>
    </Popover>
  )
}

function SearchFilter({ title, value, onChange }: FilterProps) {
  const [typed, setTyped] = useState(value)
  // Adopt an outside change of `value` (e.g. a cleared filter) during render
  // rather than in an effect, which would paint the stale text first.
  const [seen, setSeen] = useState(value)
  if (value !== seen) {
    setSeen(value)
    setTyped(value)
  }

  useEffect(() => {
    const timer = setTimeout(() => {
      if (typed !== value) onChange(typed)
    }, 250)
    return () => clearTimeout(timer)
  }, [typed, value, onChange])

  return (
    <InputGroup className="order-first h-10 w-full px-3 sm:order-none sm:w-60">
      <InputGroupAddon>
        <HugeiconsIcon icon={Search01Icon} strokeWidth={2} />
      </InputGroupAddon>
      <InputGroupInput
        aria-label={title}
        placeholder={
          /^search\b/i.test(title) ? title : `Search ${title.toLowerCase()}`
        }
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
      />
    </InputGroup>
  )
}
