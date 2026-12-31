import { useState } from "react"
import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { z } from "zod"

import { Button } from "@workspace/ui/components/button"
import { Card } from "@workspace/ui/components/card"
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@workspace/ui/components/field"
import { Input } from "@workspace/ui/components/input"
import { PasswordInput } from "@workspace/ui/components/password-input"

import { ApiError } from "@/lib/api"
import { useLogin } from "@/lib/auth"
import { BotMotherMark } from "@/components/BotMotherMark"

const schema = z.object({
  email: z.string().email("Enter a valid email."),
  password: z.string().min(1, "Password is required."),
})
type FormValues = z.infer<typeof schema>

export function Login() {
  const login = useLogin()
  // Said until something is typed again.
  const [problem, setProblem] = useState<string | null>(null)
  const {
    register,
    handleSubmit,
    setFocus,
    formState: { errors },
  } = useForm<FormValues>({ resolver: zodResolver(schema) })

  const onSubmit = (values: FormValues) => {
    setProblem(null)
    login.mutate(values, {
      onError: (error) => {
        setProblem(
          error instanceof ApiError && error.status === 401
            ? "Invalid email or password."
            : "Something went wrong. Try again."
        )
        setFocus("password")
      },
    })
  }

  const passwordError = errors.password?.message ?? problem
  const clear = { onChange: () => setProblem(null) }

  return (
    <main className="flex min-h-svh items-center justify-center p-4">
      <div className="flex w-full max-w-100 flex-col gap-6">
        <header className="flex flex-col items-center gap-3 text-center">
          <BotMotherMark className="size-20" />
          <div className="flex flex-col gap-1">
            <h1 className="text-[30px]/9 font-extrabold">BotMother</h1>
            <p className="font-medium text-muted-foreground">
              Sign in to the control panel
            </p>
          </div>
        </header>

        <Card>
          <form
            onSubmit={handleSubmit(onSubmit)}
            className="flex flex-col gap-6 px-(--card-space)"
            noValidate
          >
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="email">Email</FieldLabel>
                <Input
                  id="email"
                  type="email"
                  autoComplete="username"
                  autoFocus
                  placeholder="you@company.com"
                  aria-invalid={!!errors.email || undefined}
                  aria-describedby="email-error"
                  {...register("email", clear)}
                />
                <FieldError id="email-error">
                  {errors.email?.message}
                </FieldError>
              </Field>
              <Field>
                <FieldLabel htmlFor="password">Password</FieldLabel>
                <PasswordInput
                  id="password"
                  aria-invalid={!!passwordError || undefined}
                  aria-describedby="password-error"
                  {...register("password", clear)}
                />
                <FieldError id="password-error">{passwordError}</FieldError>
              </Field>
            </FieldGroup>
            <Button type="submit" loading={login.isPending}>
              Sign in
            </Button>
          </form>
        </Card>
      </div>
    </main>
  )
}
