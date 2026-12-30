import { useNavigate } from "react-router-dom"
import { useQuery } from "@tanstack/react-query"
import { HugeiconsIcon } from "@hugeicons/react"
import {
  PlusSignIcon,
  ServerStack01Icon,
  Tick02Icon,
} from "@hugeicons/core-free-icons"

import { Avatar, AvatarFallback } from "@workspace/ui/components/avatar"
import { Badge } from "@workspace/ui/components/badge"
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandEmptyTitle,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@workspace/ui/components/command"

import { bots } from "@/lib/api"
import { useCanWrite } from "@/lib/auth"
import { useIconResolver } from "@/lib/icons"
import { STATUS_VARIANT } from "@/lib/status"
import { host } from "@/lib/text"

/** Goes to another bot. One list for two bots or two hundred, so it searches. */
export function BotPicker({
  open,
  onOpenChange,
  currentId,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  currentId: string
}) {
  const navigate = useNavigate()
  const canWrite = useCanWrite()
  const list = useQuery({
    queryKey: ["bots"],
    queryFn: () => bots.list(),
    enabled: open,
  })
  const all = list.data ?? []
  const resolveIcon = useIconResolver(all.map((b) => b.icon))

  const go = (to: string) => {
    onOpenChange(false)
    navigate(to)
  }

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange} label="Switch bot">
      <Command>
        <CommandInput placeholder="Search bots" />
        <CommandList aria-label="Bots">
          <CommandGroup heading="Bots">
            {all.map((b) => (
              <CommandItem
                key={b.id}
                value={b.name}
                keywords={[b.base_url, b.status]}
                onSelect={() =>
                  b.id === currentId ? onOpenChange(false) : go(`/bots/${b.id}`)
                }
              >
                <Avatar size="sm">
                  <AvatarFallback>
                    <HugeiconsIcon icon={resolveIcon(b.icon)} strokeWidth={2} />
                  </AvatarFallback>
                </Avatar>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate">{b.name}</span>
                  <span className="truncate text-[13px]/[18px] font-medium text-muted-foreground">
                    {host(b.base_url)}
                  </span>
                </span>
                {b.status !== "active" && (
                  <Badge
                    size="sm"
                    variant={STATUS_VARIANT[b.status] ?? "secondary"}
                    className="capitalize"
                  >
                    {b.status}
                  </Badge>
                )}
                {b.id === currentId && (
                  <HugeiconsIcon
                    icon={Tick02Icon}
                    strokeWidth={2}
                    className="text-link"
                  />
                )}
              </CommandItem>
            ))}
          </CommandGroup>
          <CommandGroup heading="Workspace">
            <CommandItem value="Fleet" onSelect={() => go("/fleet")}>
              <HugeiconsIcon icon={ServerStack01Icon} strokeWidth={2} />
              Fleet
            </CommandItem>
            {canWrite && (
              <CommandItem
                value="Connect a bot"
                keywords={["add", "new"]}
                onSelect={() => go("/connect")}
              >
                <HugeiconsIcon icon={PlusSignIcon} strokeWidth={2} />
                Connect a bot
              </CommandItem>
            )}
          </CommandGroup>
        </CommandList>
        <CommandEmpty>
          <CommandEmptyTitle>
            {list.isLoading ? "Loading bots" : "No bots found"}
          </CommandEmptyTitle>
        </CommandEmpty>
      </Command>
    </CommandDialog>
  )
}
