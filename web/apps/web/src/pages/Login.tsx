import { useEffect, useState } from "react"
import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { z } from "zod"
import { HugeiconsIcon } from "@hugeicons/react"
import { Alert02Icon, RoboticIcon } from "@hugeicons/core-free-icons"

import { Field, FieldLabel } from "@workspace/ui/components/field"
import { Input } from "@workspace/ui/components/input"

import { ApiError } from "@/lib/api"
import { useLogin } from "@/lib/auth"
import { TonButton } from "@/components/ton/ui"
import { useTonBody } from "@/components/ton/useTonBody"

const schema = z.object({
  email: z.string().email("Enter a valid email."),
  password: z.string().min(1, "Password is required."),
})
type FormValues = z.infer<typeof schema>

/** How long a rejected-login message stays before fading (transitions.css --revert-hold). */
const ERROR_HOLD_MS = 3300

export function Login() {
  useTonBody()
  const login = useLogin()
  // Rejected login: shake the fields once (cleared by onAnimationEnd) and show
  // the message for a few seconds. State, not classList, so it survives re-renders.
  const [shaking, setShaking] = useState(false)
  const [failedAt, setFailedAt] = useState<number | null>(null)

  useEffect(() => {
    if (failedAt == null) return
    const t = window.setTimeout(() => setFailedAt(null), ERROR_HOLD_MS)
    return () => window.clearTimeout(t)
  }, [failedAt])

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<FormValues>({ resolver: zodResolver(schema) })

  const onSubmit = (values: FormValues) => {
    login.mutate(values, {
      onError: () => {
        setShaking(true)
        setFailedAt(Date.now())
      },
    })
  }

  const authError =
    login.error instanceof ApiError && login.error.status === 401
      ? "Invalid email or password."
      : "Something went wrong. Try again."

  return (
    <div className="ton flex min-h-svh items-center justify-center p-4">
      <div className="t-fade flex w-full max-w-[400px] flex-col gap-5">
        <div className="flex flex-col items-center gap-3 text-center">
          <span className="ton-avatar !size-16" data-tone="blue">
            <HugeiconsIcon icon={RoboticIcon} className="size-8" />
          </span>
          <div>
            <h1 className="ton-title">BotMother</h1>
            <p className="mt-1 text-sm text-[var(--ton-text-2)]">
              Sign in to the control panel.
            </p>
          </div>
        </div>

        <form
          onSubmit={handleSubmit(onSubmit)}
          className="ton-card flex flex-col gap-5 p-6"
          noValidate
        >
          <div
            className={`t-input flex flex-col gap-5 ${shaking ? "is-shaking" : ""}`}
            onAnimationEnd={() => setShaking(false)}
          >
            <Field data-invalid={!!errors.email || undefined}>
              <FieldLabel htmlFor="email">Email</FieldLabel>
              <Input
                id="email"
                type="email"
                autoComplete="email"
                autoFocus
                placeholder="you@company.com"
                aria-invalid={!!errors.email || failedAt != null || undefined}
                {...register("email")}
              />
              {errors.email && (
                <p className="text-sm text-[var(--ton-down)]">
                  {errors.email.message}
                </p>
              )}
            </Field>

            <Field data-invalid={!!errors.password || undefined}>
              <FieldLabel htmlFor="password">Password</FieldLabel>
              <Input
                id="password"
                type="password"
                autoComplete="current-password"
                aria-invalid={
                  !!errors.password || failedAt != null || undefined
                }
                {...register("password")}
              />
              {errors.password && (
                <p className="text-sm text-[var(--ton-down)]">
                  {errors.password.message}
                </p>
              )}
            </Field>
          </div>

          {failedAt != null && (
            <div className="ton-notice t-pop" data-tone="red" role="alert">
              <HugeiconsIcon icon={Alert02Icon} />
              <span>{authError}</span>
            </div>
          )}

          <TonButton
            type="submit"
            tone="primary"
            size="l"
            className="w-full"
            loading={login.isPending}
          >
            Sign in
          </TonButton>
        </form>
      </div>
    </div>
  )
}
