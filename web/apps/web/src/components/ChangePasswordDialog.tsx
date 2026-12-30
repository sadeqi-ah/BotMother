import { useState } from "react"
import { useMutation } from "@tanstack/react-query"
import { toast } from "sonner"

import { Button } from "@workspace/ui/components/button"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@workspace/ui/components/field"
import { PasswordInput } from "@workspace/ui/components/password-input"

import { account } from "@/lib/api"
import { errorText } from "@/lib/error"
import { FormDialog } from "@/components/page"

const SHORTEST = 10

export function ChangePasswordDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
}) {
  const [current, setCurrent] = useState("")
  const [next, setNext] = useState("")
  const [confirm, setConfirm] = useState("")
  const mismatch = confirm.length > 0 && next !== confirm
  const tooShort = next.length > 0 && next.length < SHORTEST

  const close = (o: boolean) => {
    if (!o) {
      setCurrent("")
      setNext("")
      setConfirm("")
    }
    onOpenChange(o)
  }

  const change = useMutation({
    mutationFn: () => account.changePassword(current, next),
    onSuccess: () => {
      toast.success("Password changed")
      close(false)
    },
    onError: (e) =>
      toast.error("Could not change password", { description: errorText(e) }),
  })

  return (
    <FormDialog
      open={open}
      onOpenChange={close}
      title="Change password"
      description="You'll stay signed in on this device."
      footer={
        <Button
          type="submit"
          form="change-password"
          loading={change.isPending}
          disabled={!current || next.length < SHORTEST || next !== confirm}
        >
          Change password
        </Button>
      }
    >
      <form
        id="change-password"
        onSubmit={(e) => {
          e.preventDefault()
          if (next === confirm) change.mutate()
        }}
      >
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="pw-current">Current password</FieldLabel>
            <PasswordInput
              id="pw-current"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="pw-new">New password</FieldLabel>
            <PasswordInput
              id="pw-new"
              autoComplete="new-password"
              value={next}
              onChange={(e) => setNext(e.target.value)}
              aria-invalid={tooShort || undefined}
              aria-describedby="pw-new-hint"
            />
            <FieldDescription id="pw-new-hint">
              At least {SHORTEST} characters.
            </FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="pw-confirm">Confirm new password</FieldLabel>
            <PasswordInput
              id="pw-confirm"
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              aria-invalid={mismatch || undefined}
              aria-describedby="pw-confirm-error"
            />
            <FieldError id="pw-confirm-error">
              {mismatch && "Passwords do not match."}
            </FieldError>
          </Field>
        </FieldGroup>
      </form>
    </FormDialog>
  )
}
