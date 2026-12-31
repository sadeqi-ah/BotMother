import { Tabs, TabsList, TabsTrigger } from "@workspace/ui/components/tabs"

const PERIODS = [7, 30, 90]

/** How many days the charts below it cover. */
export function PeriodPicker({
  value,
  onChange,
}: {
  value: number
  onChange: (days: number) => void
}) {
  return (
    <Tabs value={String(value)} onValueChange={(v) => onChange(Number(v))}>
      <TabsList aria-label="Chart period">
        {PERIODS.map((days) => (
          <TabsTrigger
            key={days}
            value={String(days)}
            aria-label={`${days} days`}
          >
            {days}d
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  )
}
