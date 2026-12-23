import { Segmented } from "./Segmented"

const PERIODS = [
  { value: "7", label: "7d" },
  { value: "30", label: "30d" },
  { value: "90", label: "90d" },
]

/** How many days the charts below it cover. */
export function PeriodPicker({
  value,
  onChange,
}: {
  value: number
  onChange: (days: number) => void
}) {
  return (
    <Segmented
      ariaLabel="Chart period"
      options={PERIODS}
      value={String(value)}
      onChange={(v) => onChange(Number(v))}
    />
  )
}
