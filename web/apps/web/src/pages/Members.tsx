import { useState } from "react"
import { Link } from "react-router-dom"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { HugeiconsIcon } from "@hugeicons/react"
import { Alert02Icon, ArrowLeft02Icon, UserAdd01Icon } from "@hugeicons/core-free-icons"

import { Button } from "@workspace/ui/components/button"
import { Badge } from "@workspace/ui/components/badge"
import { Input } from "@workspace/ui/components/input"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { Field, FieldDescription, FieldLabel } from "@workspace/ui/components/field"
import { Alert, AlertTitle, AlertDescription } from "@workspace/ui/components/alert"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/dialog"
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

const ROLES: { value: Role; label: string; hint: string }[] = [
  { value: "owner", label: "Owner", hint: "Everything, including members" },
  { value: "operator", label: "Operator", hint: "Run actions, edit bots and settings" },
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
    mutationFn: ({ userId, role }: { userId: string; role: Role }) => members.setRole(userId, role),
    onSuccess: (_, v) => {
      toast.add({ title: `Role changed to ${v.role}`, type: "success" })
      qc.invalidateQueries({ queryKey: ["members"] })
      qc.invalidateQueries({ queryKey: ["me"] })
    },
    onError: (e) => toast.add({ title: "Could not change role", description: errText(e), type: "error" }),
  })

  const remove = useMutation({
    mutationFn: (userId: string) => members.remove(userId),
    onSuccess: () => {
      toast.add({ title: "Member removed", type: "success" })
      setRemoving(null)
      qc.invalidateQueries({ queryKey: ["members"] })
    },
    onError: (e) => toast.add({ title: "Could not remove member", description: errText(e), type: "error" }),
  })

  const list = q.data?.members ?? []

  return (
    <div className="mx-auto flex min-h-svh max-w-5xl flex-col gap-6 p-6">
      <header className="flex items-center gap-3 border-b border-border pb-4">
        <Link to="/">
          <Button variant="ghost" size="sm">
            <HugeiconsIcon icon={ArrowLeft02Icon} data-icon="inline-start" />
            Bots
          </Button>
        </Link>
        <h1 className="text-lg font-semibold">Members</h1>
        {isOwner && (
          <Button size="sm" className="ml-auto" onClick={() => setAdding(true)}>
            <HugeiconsIcon icon={UserAdd01Icon} data-icon="inline-start" />
            Add member
          </Button>
        )}
      </header>

      {q.isError && (
        <Alert variant="destructive">
          <HugeiconsIcon icon={Alert02Icon} data-icon="inline-start" />
          <AlertTitle>Could not load members</AlertTitle>
          <AlertDescription>{errText(q.error)}</AlertDescription>
        </Alert>
      )}

      {q.isLoading ? (
        <div className="flex flex-col gap-2">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-left text-sm">
            <thead className="bg-muted/40 text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-4 py-3">Member</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3 whitespace-nowrap">Added</th>
                {isOwner && <th className="px-4 py-3 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {list.map((m) => {
                const isSelf = m.user_id === me.data?.user_id
                return (
                  <tr key={m.user_id} className="t-fade align-middle">
                    <td className="px-4 py-3">
                      <div className="flex flex-col">
                        <span className="font-medium">
                          {m.name || m.email}
                          {isSelf && <span className="ml-2 text-xs text-muted-foreground">(you)</span>}
                        </span>
                        {m.name && <span className="text-xs text-muted-foreground">{m.email}</span>}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      {isOwner ? (
                        <Select
                          value={m.role}
                          onValueChange={(v) => v && v !== m.role && setRole.mutate({ userId: m.user_id, role: v as Role })}
                          disabled={setRole.isPending}
                        >
                          <SelectTrigger size="sm" className="min-w-32 text-xs" aria-label={`Role for ${m.email}`}>
                            <SelectValue>{(v) => ROLES.find((r) => r.value === v)?.label ?? String(v)}</SelectValue>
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
                        <Badge variant="outline">{m.role}</Badge>
                      )}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-muted-foreground">
                      {new Date(m.created_at).toLocaleDateString()}
                    </td>
                    {isOwner && (
                      <td className="px-4 py-3 text-right">
                        <Button variant="ghost" size="sm" onClick={() => setRemoving(m)}>
                          Remove
                        </Button>
                      </td>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {isOwner && <AddMemberDialog open={adding} onOpenChange={setAdding} />}

      <Dialog open={removing != null} onOpenChange={(o) => !o && setRemoving(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Remove member</DialogTitle>
            <DialogDescription>
              {removing?.email} loses access to this tenant on their next request. Their account
              is kept, so they can be added back later.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRemoving(null)} disabled={remove.isPending}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={remove.isPending}
              onClick={() => removing && remove.mutate(removing.user_id)}
            >
              {remove.isPending ? "Removing…" : "Remove"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function AddMemberDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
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
    onError: (e) => toast.add({ title: "Could not add member", description: errText(e), type: "error" }),
  })

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) reset()
        onOpenChange(o)
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add member</DialogTitle>
          <DialogDescription>
            BotMother sends no email. Set a temporary password and share it with them yourself; they can
            change it from the account menu.
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            add.mutate()
          }}
        >
          <Field>
            <FieldLabel htmlFor="member-email">Email</FieldLabel>
            <Input id="member-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field>
            <FieldLabel htmlFor="member-name">Name</FieldLabel>
            <Input id="member-name" value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field>
            <FieldLabel htmlFor="member-role">Role</FieldLabel>
            <Select value={role} onValueChange={(v) => v && setRole(v as Role)}>
              <SelectTrigger id="member-role">
                <SelectValue>{(v) => ROLES.find((r) => r.value === v)?.label ?? String(v)}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {ROLES.map((r) => (
                  <SelectItem key={r.value} value={r.value}>
                    {r.label} <span className="text-muted-foreground">· {r.hint}</span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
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
            <FieldDescription>At least 10 characters. Ignored if the email already has an account.</FieldDescription>
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={add.isPending}>
              Cancel
            </Button>
            <Button type="submit" disabled={add.isPending || !email}>
              {add.isPending ? "Adding…" : "Add member"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
