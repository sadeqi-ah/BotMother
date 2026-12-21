import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Delete02Icon, UserAdd01Icon } from "@hugeicons/core-free-icons"

import { Input } from "@workspace/ui/components/input"
import {
  Field,
  FieldDescription,
  FieldLabel,
} from "@workspace/ui/components/field"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select"
import { toast } from "@workspace/ui/components/toast"

import { members, ApiError, type Member, type Role } from "@/lib/api"
import { useIsOwner, useMe } from "@/lib/auth"
import {
  ErrorCard,
  PageHeader,
  SkeletonRows,
  Tag,
  TonButton,
  TonDialog,
  RadioList,
} from "@/components/ton/ui"

const ROLES: { value: Role; label: string; hint: string }[] = [
  { value: "owner", label: "Owner", hint: "Everything, including members" },
  {
    value: "operator",
    label: "Operator",
    hint: "Run actions, edit bots and settings",
  },
  { value: "viewer", label: "Viewer", hint: "Read-only" },
]

function errText(e: unknown) {
  return e instanceof ApiError ? e.message : "Please try again."
}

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
      toast.add({ title: `Role changed to ${v.role}`, type: "success" })
      qc.invalidateQueries({ queryKey: ["members"] })
      qc.invalidateQueries({ queryKey: ["me"] })
    },
    onError: (e) =>
      toast.add({
        title: "Could not change role",
        description: errText(e),
        type: "error",
      }),
  })

  const remove = useMutation({
    mutationFn: (userId: string) => members.remove(userId),
    onSuccess: () => {
      toast.add({ title: "Member removed", type: "success" })
      setRemoving(null)
      qc.invalidateQueries({ queryKey: ["members"] })
    },
    onError: (e) =>
      toast.add({
        title: "Could not remove member",
        description: errText(e),
        type: "error",
      }),
  })

  const list = q.data?.members ?? []

  return (
    <>
      <PageHeader
        title="Members"
        subtitle="Who can access this workspace · owners manage roles"
        actions={
          isOwner && (
            <TonButton
              tone="primary"
              icon={UserAdd01Icon}
              onClick={() => setAdding(true)}
            >
              Add member
            </TonButton>
          )
        }
      />

      {q.isError && (
        <ErrorCard title="Could not load members" error={q.error} />
      )}

      {q.isLoading ? (
        <SkeletonRows rows={4} height={56} />
      ) : (
        list.length > 0 && (
          <div className="ton-card ton-scroll overflow-x-auto">
            <table className="ton-table">
              <thead>
                <tr>
                  <th>Member</th>
                  <th>Role</th>
                  <th>Added</th>
                  {isOwner && <th aria-label="Actions" />}
                </tr>
              </thead>
              <tbody>
                {list.map((m) => {
                  const isSelf = m.user_id === me.data?.user_id
                  const label = m.name || m.email
                  return (
                    <tr key={m.user_id}>
                      <td className="!h-14">
                        <span className="flex items-center gap-3">
                          <span
                            className="ton-avatar !size-9"
                            data-tone={isSelf ? "blue" : "neutral"}
                          >
                            {label.charAt(0).toUpperCase()}
                          </span>
                          <span className="flex min-w-0 flex-col">
                            <span className="font-medium">
                              {label}
                              {isSelf && (
                                <span className="ml-2 text-xs text-[var(--ton-text-2)]">
                                  (you)
                                </span>
                              )}
                            </span>
                            {m.name && (
                              <span className="text-xs text-[var(--ton-text-2)]">
                                {m.email}
                              </span>
                            )}
                          </span>
                        </span>
                      </td>
                      <td>
                        {isOwner ? (
                          <Select
                            value={m.role}
                            onValueChange={(v) =>
                              v &&
                              v !== m.role &&
                              setRole.mutate({
                                userId: m.user_id,
                                role: v as Role,
                              })
                            }
                            disabled={setRole.isPending}
                          >
                            <SelectTrigger
                              className="ton-pill"
                              aria-label={`Role for ${m.email}`}
                            >
                              <SelectValue>
                                {(v) =>
                                  ROLES.find((r) => r.value === v)?.label ??
                                  String(v)
                                }
                              </SelectValue>
                            </SelectTrigger>
                            <SelectContent>
                              {ROLES.map((r) => (
                                <SelectItem key={r.value} value={r.value}>
                                  {r.label}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        ) : (
                          <Tag
                            tone={
                              m.role === "owner"
                                ? "blue"
                                : m.role === "operator"
                                  ? "green"
                                  : "amber"
                            }
                          >
                            <span className="capitalize">{m.role}</span>
                          </Tag>
                        )}
                      </td>
                      <td className="text-[var(--ton-text-2)]">
                        {new Date(m.created_at).toLocaleDateString()}
                      </td>
                      {isOwner && (
                        <td className="text-right">
                          <button
                            type="button"
                            className="ton-link !text-[var(--ton-down)]"
                            onClick={() => setRemoving(m)}
                          >
                            Remove
                          </button>
                        </td>
                      )}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )
      )}

      {isOwner && <AddMemberDialog open={adding} onOpenChange={setAdding} />}

      <TonDialog
        open={removing != null}
        onOpenChange={(o) => !o && setRemoving(null)}
        icon={Delete02Icon}
        tone="red"
        title="Remove member"
        description={`${removing?.email ?? ""} loses access to this workspace on their next request. Their account is kept, so they can be added back later.`}
        footer={
          <>
            <TonButton
              tone="ghost"
              onClick={() => setRemoving(null)}
              disabled={remove.isPending}
            >
              Cancel
            </TonButton>
            <TonButton
              loading={remove.isPending}
              tone="danger"
              disabled={remove.isPending}
              onClick={() => removing && remove.mutate(removing.user_id)}
            >
              Remove
            </TonButton>
          </>
        }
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
      toast.add({ title: `${m.email} added as ${m.role}`, type: "success" })
      qc.invalidateQueries({ queryKey: ["members"] })
      reset()
      onOpenChange(false)
    },
    onError: (e) =>
      toast.add({
        title: "Could not add member",
        description: errText(e),
        type: "error",
      }),
  })

  return (
    <TonDialog
      open={open}
      onOpenChange={(o) => {
        if (!o) reset()
        onOpenChange(o)
      }}
      icon={UserAdd01Icon}
      title="Add member"
      description="BotMother sends no email. Set a temporary password and share it yourself; they can change it from the account menu."
      footer={
        <>
          <TonButton
            tone="ghost"
            onClick={() => onOpenChange(false)}
            disabled={add.isPending}
          >
            Cancel
          </TonButton>
          <TonButton
            loading={add.isPending}
            tone="primary"
            type="submit"
            form="add-member"
            disabled={add.isPending || !email}
          >
            Add member
          </TonButton>
        </>
      }
    >
      <form
        id="add-member"
        className="flex flex-col gap-3.5"
        onSubmit={(e) => {
          e.preventDefault()
          add.mutate()
        }}
      >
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
          <RadioList
            name="member-role"
            ariaLabel="Role"
            value={role}
            onChange={setRole}
            disabled={add.isPending}
            options={ROLES.map((r) => ({
              value: r.value,
              label: r.label,
              description: r.hint,
            }))}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="member-password">Temporary password</FieldLabel>
          <Input
            id="member-password"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <FieldDescription>
            At least 10 characters. Ignored if the email already has an account.
          </FieldDescription>
        </Field>
      </form>
    </TonDialog>
  )
}
