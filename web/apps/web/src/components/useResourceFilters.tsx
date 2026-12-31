import { useState, type ReactNode } from "react"

import { Button } from "@workspace/ui/components/button"
import { Calendar } from "@workspace/ui/components/calendar"
import type { DataTableFilter } from "@workspace/ui/components/data-table"
import { fromIsoDay, toIsoDay } from "@workspace/ui/lib/dates"

import {
  completeConditions,
  parseConditions,
  type ConditionsDraft,
} from "@/lib/audience"
import { useBotSchema } from "@/lib/botSchema"
import type { SchemaFilter } from "@/lib/schema"
import { plural } from "@/lib/text"
import { useManyRowOptions } from "@/lib/useRowOptions"
import { AudienceBuilder } from "@/components/AudienceBuilder"
import { FormDialog } from "@/components/page"
import { TextFilter } from "@/components/TextFilter"

/**
 * The declared filters of a resource, as filters of the DataTable. Purely
 * schema-driven (I10). A choice is part of the table's query; the others keep
 * their value here, through onChange. An empty value turns a filter off.
 */
export function useResourceFilters(
  filters: SchemaFilter[],
  values: Record<string, string>,
  onChange: (param: string, value: string) => void
): { filters: DataTableFilter<unknown>[]; dialog: ReactNode } {
  const fields = useBotSchema()?.schema.audience?.fields
  const sources = filters.flatMap((f) => f["x-options-from"] ?? [])
  const rowOptions = useManyRowOptions(sources)
  const [audience, setAudience] = useState<{
    param: string
    draft?: ConditionsDraft
  }>()
  const [isOpen, setOpen] = useState(false)

  const complete = fields && completeConditions(audience?.draft, fields)
  const apply = (value: string) => {
    if (audience) onChange(audience.param, value)
    setOpen(false)
  }

  return {
    filters: filters.flatMap((f): DataTableFilter<unknown>[] => {
      const value = values[f.param] ?? ""
      const custom = {
        id: f.param,
        label: f.title,
        type: "custom" as const,
        value,
        onClear: () => onChange(f.param, ""),
      }

      if (f.type === "audience") {
        if (!fields) return []
        const count = parseConditions(value)?.rules.length ?? 0
        return [
          {
            ...custom,
            summary: count ? plural(count, "condition") : undefined,
            onOpen: () => {
              setAudience({ param: f.param, draft: parseConditions(value) })
              setOpen(true)
            },
          },
        ]
      }

      if (f.type === "date") {
        const day = value ? fromIsoDay(value) : null
        return [
          {
            ...custom,
            summary: day
              ? day.toLocaleDateString(undefined, { dateStyle: "medium" })
              : value || undefined,
            render: (close: () => void) => (
              <Calendar
                value={day}
                defaultMonth={day ?? undefined}
                onValueChange={(next) => {
                  onChange(f.param, next ? toIsoDay(next) : "")
                  close()
                }}
              />
            ),
          },
        ]
      }

      const from = f["x-options-from"]
      const options = from
        ? rowOptions[sources.indexOf(from)]?.map((o) => ({
            value: String(o.value),
            label: o.label,
          }))
        : f.options?.map((o) => ({ value: o, label: o }))
      if (options && (from || options.length > 0)) {
        // What is picked keeps its place while the rows load, or without one.
        if (value && !options.some((o) => o.value === value))
          options.unshift({ value, label: value })
        return [{ id: f.param, label: f.title, single: true, options }]
      }

      // Also when the rows could not be loaded: the value can still be typed.
      return [
        {
          ...custom,
          summary: value || undefined,
          render: (close: () => void) => (
            <TextFilter
              title={f.title}
              value={value}
              onApply={(next) => {
                onChange(f.param, next)
                close()
              }}
            />
          ),
        },
      ]
    }),
    // An unfinished rule can't be applied: leaving it out would show too many
    // rows.
    dialog: audience && (
      <FormDialog
        open={isOpen}
        onOpenChange={setOpen}
        className="sm:max-w-160"
        title={filters.find((f) => f.param === audience.param)?.title}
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
        <AudienceBuilder
          value={audience.draft}
          onChange={(draft) => setAudience({ ...audience, draft })}
        />
      </FormDialog>
    ),
  }
}
