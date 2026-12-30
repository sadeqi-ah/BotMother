import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { HugeiconsIcon } from "@hugeicons/react"
import { Delete02Icon, UserAdd01Icon } from "@hugeicons/core-free-icons"
import { toast } from "sonner"

import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@workspace/ui/components/field"
import { Input } from "@workspace/ui/components/input"
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "@workspace/ui/components/item"
import { PasswordInput } from "@workspace/ui/components/password-input"
import {
  RadioGroup,
  RadioGroupCard,
  RadioGroupCardDescription,
  RadioGroupCardTitle,
} from "@workspace/ui/components/radio-group"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select"

import { members, type Member, type Role } from "@/lib/api"
import { useIsOwner, useMe } from "@/lib/auth"
import { initial } from "@/lib/text"
import { errorText } from "@/lib/error"
import {
  ConfirmDialog,
  ErrorNotice,
  FormDialog,
  LoadingRows,
  PageTitle,
} from "@/components/page"

const ROLES: { value: Role; label: string; hint: string }[] = [
  { value: "owner", label: "Owner", hint: "Everything, including members" },
  {
    value: "operator",
    label: "Operator",
    hint: "Run actions, edit bots and settings",
  },
  { value: "viewer", label: "Viewer", hint: "Read-only" },
]

// Members manages who can access the active tenant. Everyone can see the list;
// only owners can add, re-role or remove (enforced by the backend, L34).
export function Members() {
  const isOwner = useIsOwner()
  const me = useMe()
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ["members"], queryFn: () => members.list() })
  const [adding, setAdding] = useState(false)
  const [removing, setRemoving] = useState<Member | null>(null)

  const setRole = useMutation({
    mutationFn: ({ userId, role }: { userId: string; role: Role }) =>
      members.setRole(userId, role),
    onSuccess: (_, v) => {
      toast.success(`Role changed to ${v.role}`)
      qc.invalidateQueries({ queryKey: ["members"] })
      qc.invalidateQueries({ queryKey: ["me"] })
    },
    onError: (e) =>
      toast.error("Could not change role", { description: errorText(e) }),
  })

  const remove = useMutation({
    mutationFn: (userId: string) => members.remove(userId),
    onSuccess: () => {
      toast.success("Member removed")
      setRemoving(null)
      qc.invalidateQueries({ queryKey: ["members"] })
    },
    onError: (e) =>
      toast.error("Could not remove member", { description: errorText(e) }),
  })

  const list = q.data?.members ?? []

  return (
    <>
      <PageTitle
        title="Members"
        description="Who can access this workspace"
        actions={
          isOwner && (
            <Button size="sm" onClick={() => setAdding(true)}>
              <HugeiconsIcon icon={UserAdd01Icon} strokeWidth={2} />
              Add member
            </Button>
          )
        }
      />

      {q.isError && (
        <ErrorNotice
          title="Could not load members"
          error={q.error}
          onRetry={() => q.refetch()}
        />
      )}
      {q.isLoading && <LoadingRows rows={4} />}

      {list.length > 0 && (
        <ItemGroup>
          {list.map((m) => {
            const isSelf = m.user_id === me.data?.user_id
            const label = m.name || m.email
            return (
              <Item key={m.user_id}>
                <ItemMedia
                  variant="image"
                  className={
                    isSelf
                      ? undefined
                      : "bg-secondary text-secondary-foreground"
                  }
                >
                  {initial(label)}
                </ItemMedia>
                <ItemContent>
                  <ItemTitle>
                    {label}
                    {isSelf && <Badge size="sm">You</Badge>}
                  </ItemTitle>
                  <ItemDescription className="line-clamp-1">
                    {m.name && `${m.email} · `}
                    Added {new Date(m.created_at).toLocaleDateString()}
                  </ItemDescription>
                </ItemContent>
                <ItemActions>
                  {isOwner ? (
                    <Select
                      value={m.role}
                      disabled={setRole.isPending}
                      onValueChange={(role) =>
                        role !== m.role &&
                        setRole.mutate({
                          userId: m.user_id,
                          role: role as Role,
                        })
                      }
                    >
                      <SelectTrigger
                        size="sm"
                        aria-label={`Role of ${m.email}`}
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent align="end">
                        {ROLES.map((r) => (
                          <SelectItem key={r.value} value={r.value}>
                            {r.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <Badge variant="secondary" className="capitalize">
                      {m.role}
                    </Badge>
                  )}
                  {isOwner && (
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label={`Remove ${m.email}`}
                      onClick={() => setRemoving(m)}
                    >
                      <HugeiconsIcon icon={Delete02Icon} strokeWidth={2} />
                    </Button>
                  )}
                </ItemActions>
              </Item>
            )
          })}
        </ItemGroup>
      )}

      {isOwner && <AddMemberDialog open={adding} onOpenChange={setAdding} />}

      <ConfirmDialog
        open={removing != null}
        onOpenChange={(o) => !o && setRemoving(null)}
        title="Remove member?"
        description={`${removing?.email ?? ""} loses access to this workspace on their next request. Their account is kept, so they can be added back later.`}
        confirmLabel="Remove"
        pending={remove.isPending}
        onConfirm={() => removing && remove.mutate(removing.user_id)}
      />
    </>
  )
}

function AddMemberDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
}) {
  const qc = useQueryClient()
  const [email, setEmail] = useState("")
  const [name, setName] = useState("")
  const [role, setRole] = useState<Role>("viewer")
  const [password, setPassword] = useState("")

  const reset = () => {
    setEmail("")
    setName("")
    setRole("viewer")
    setPassword("")
  }

  const add = useMutation({
    mutationFn: () => members.add({ email, name, role, password }),
    onSuccess: (m) => {
      toast.success(`${m.email} added as ${m.role}`)
      qc.invalidateQueries({ queryKey: ["members"] })
      reset()
      onOpenChange(false)
    },
    onError: (e) =>
      toast.error("Could not add member", { description: errorText(e) }),
  })

  return (
    <FormDialog
      open={open}
      onOpenChange={(o) => {
        if (!o) reset()
        onOpenChange(o)
      }}
      title="Add member"
      description="BotMother sends no email. Set a temporary password and share it yourself; they can change it from their account."
      footer={
        <Button
          type="submit"
          form="add-member"
          loading={add.isPending}
          disabled={!email}
        >
          Add member
        </Button>
      }
    >
      <form
        id="add-member"
        onSubmit={(e) => {
          e.preventDefault()
          add.mutate()
        }}
      >
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="member-email">Email</FieldLabel>
            <Input
              id="member-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="member-name">Name</FieldLabel>
            <Input
              id="member-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel id="member-role">Role</FieldLabel>
            <RadioGroup
              aria-labelledby="member-role"
              value={role}
              onValueChange={(v) => setRole(v as Role)}
              disabled={add.isPending}
            >
              {ROLES.map((r) => (
                <RadioGroupCard key={r.value} value={r.value}>
                  <RadioGroupCardTitle>{r.label}</RadioGroupCardTitle>
                  <RadioGroupCardDescription>
                    {r.hint}
                  </RadioGroupCardDescription>
                </RadioGroupCard>
              ))}
            </RadioGroup>
          </Field>
          <Field>
            <FieldLabel htmlFor="member-password">
              Temporary password
            </FieldLabel>
            <PasswordInput
              id="member-password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-describedby="member-password-hint"
            />
            <FieldDescription id="member-password-hint">
              At least 10 characters. Ignored if the email already has an
              account.
            </FieldDescription>
          </Field>
        </FieldGroup>
      </form>
    </FormDialog>
  )
}
