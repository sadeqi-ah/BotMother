import { useEffect, useRef } from "react"
import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { z } from "zod"

import { Button } from "@workspace/ui/components/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card"
import { Field, FieldLabel } from "@workspace/ui/components/field"
import { Input } from "@workspace/ui/components/input"
import { Spinner } from "@workspace/ui/components/spinner"

import { ApiError } from "@/lib/api"
import { useLogin } from "@/lib/auth"
import { useReveal } from "@/hooks/use-reveal"

const schema = z.object({
  email: z.string().email("Enter a valid email."),
  password: z.string().min(1, "Password is required."),
})
type FormValues = z.infer<typeof schema>

export function Login() {
  const reveal = useReveal<HTMLDivElement>()
  const login = useLogin()
  const wrapRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLDivElement>(null)
  const revertTimer = useRef<number | null>(null)

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<FormValues>({ resolver: zodResolver(schema) })

  // Percussive shake + auto-revert on a rejected login (transitions-dev 12).
  function shakeError() {
    const wrap = wrapRef.current
    const input = inputRef.current
    if (!wrap || !input) return
    wrap.classList.add("is-error")
    input.classList.add("is-error")
    input.classList.remove("is-shaking")
    void input.offsetWidth
    input.classList.add("is-shaking")
    if (revertTimer.current) window.clearTimeout(revertTimer.current)
    revertTimer.current = window.setTimeout(() => {
      wrap.classList.remove("is-error")
      input.classList.remove("is-error")
    }, 3300)
  }

  useEffect(() => () => {
    if (revertTimer.current) window.clearTimeout(revertTimer.current)
  }, [])

  const onSubmit = (values: FormValues) => {
    login.mutate(values, { onError: shakeError })
  }

  const authError =
    login.error instanceof ApiError && login.error.status === 401
      ? "Invalid email or password."
      : login.error
        ? "Something went wrong. Try again."
        : ""

  return (
    <div className="flex min-h-svh items-center justify-center p-6">
      <div ref={reveal} className="t-reveal w-full max-w-sm">
        <Card>
          <CardHeader>
            <CardTitle>BotMother</CardTitle>
            <CardDescription>Sign in to the control plane.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4">
              <div ref={wrapRef} className="t-input-wrap flex flex-col gap-4">
                <Field data-invalid={!!errors.email || undefined}>
                  <FieldLabel htmlFor="email">Email</FieldLabel>
                  <div ref={inputRef} className="t-input rounded-md">
                    <Input
                      id="email"
                      type="email"
                      autoComplete="email"
                      aria-invalid={!!errors.email || undefined}
                      {...register("email")}
                    />
                  </div>
                  {errors.email && (
                    <p className="text-destructive text-sm">{errors.email.message}</p>
                  )}
                </Field>

                <Field data-invalid={!!errors.password || undefined}>
                  <FieldLabel htmlFor="password">Password</FieldLabel>
                  <Input
                    id="password"
                    type="password"
                    autoComplete="current-password"
                    aria-invalid={!!errors.password || undefined}
                    {...register("password")}
                  />
                  {errors.password && (
                    <p className="text-destructive text-sm">{errors.password.message}</p>
                  )}
                </Field>

                {authError && <p className="t-error-msg text-destructive text-sm">{authError}</p>}
              </div>

              <Button type="submit" disabled={login.isPending}>
                {login.isPending && <Spinner data-icon="inline-start" />}
                Sign in
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
