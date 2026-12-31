import { useEffect } from "react"
import { useNavigate } from "react-router-dom"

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

import { docPages } from "@/lib/pages"

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  target.closest("input, textarea, select, [contenteditable]") !== null

/** Searches the names of the pages and their sections. "/" opens it. */
export function DocsSearch({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const navigate = useNavigate()

  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey)
        return
      if (isTyping(event.target)) return
      event.preventDefault()
      onOpenChange(true)
    }
    document.addEventListener("keydown", press)
    return () => document.removeEventListener("keydown", press)
  }, [onOpenChange])

  const go = (to: string) => {
    onOpenChange(false)
    navigate(to)
  }

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      shortcut="k"
      label="Search docs"
    >
      <Command>
        <CommandInput placeholder="Search docs" aria-label="Search docs" />
        <CommandList>
          {docPages.map((page) => (
            <CommandGroup key={page.path} heading={page.title}>
              <CommandItem value={page.title} onSelect={() => go(page.path)}>
                {page.title}
              </CommandItem>
              {page.sections.map((section) => (
                <CommandItem
                  key={section.id}
                  value={section.title}
                  keywords={[page.title]}
                  onSelect={() => go(`${page.path}#${section.id}`)}
                >
                  {section.title}
                </CommandItem>
              ))}
            </CommandGroup>
          ))}
        </CommandList>
        <CommandEmpty>
          <CommandEmptyTitle>Nothing found</CommandEmptyTitle>
          Try the name of a page or a section.
        </CommandEmpty>
      </Command>
    </CommandDialog>
  )
}
