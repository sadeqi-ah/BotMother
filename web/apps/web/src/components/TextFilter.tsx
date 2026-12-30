import { useId, useState } from "react"

import { Button } from "@workspace/ui/components/button"
import { Field, FieldLabel } from "@workspace/ui/components/field"
import { Input } from "@workspace/ui/components/input"

/** A text to filter by, for the window of a filter. */
export function TextFilter({
  title,
  value,
  onApply,
}: {
  title: string
  value: string
  onApply: (value: string) => void
}) {
  const id = useId()
  const [text, setText] = useState(value)
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        onApply(text.trim())
      }}
    >
      <Field>
        <FieldLabel htmlFor={id}>{title}</FieldLabel>
        <Input
          id={id}
          dir="auto"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </Field>
      <Button type="submit" size="sm">
        Apply
      </Button>
    </form>
  )
}
