import { useEffect, useRef, useState, type ReactNode } from "react"
import { ArrowLeft01Icon, ArrowRight01Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { Link, Outlet, useLocation } from "react-router-dom"

import { BlobIndicator } from "@workspace/ui/components/blob-indicator"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@workspace/ui/components/collapsible"
import { HoverHighlight } from "@workspace/ui/components/hover-highlight"
import { ScrollArea } from "@workspace/ui/components/scroll-area"
import { cn } from "@workspace/ui/lib/utils"

import {
  cleanPath,
  docGroups,
  docPages,
  findPage,
  type DocPage,
  type DocSection,
} from "@/lib/pages"

const linkFocus =
  "outline-offset-2 outline-ring focus-visible:outline-2 transition-colors duration-150"

function usePage() {
  const page = findPage(useLocation().pathname)
  if (!page) throw new Error("A docs page is missing from docPages.")
  return page
}

/** Around every docs page. The sidebar stays while the pages change, so its
 * highlight can slide from one link to the next. */
export function DocsLayout() {
  return (
    <div className="mx-auto grid w-full max-w-7xl gap-14 px-5 pt-5 pb-10 md:px-6 md:pt-10 lg:grid-cols-[14.5rem_minmax(0,1fr)] xl:grid-cols-[14.5rem_minmax(0,1fr)_11.5rem]">
      <Sidebar />
      <Outlet />
    </div>
  )
}

/** One docs page. Its name and contents come from docPages. */
export function DocsPage({ children }: { children: ReactNode }) {
  const page = usePage()

  return (
    <>
      <main className="flex w-full max-w-176 min-w-0 flex-col gap-11 md:gap-13">
        <header className="flex flex-col gap-3">
          <h1 className="type-h1">{page.title}</h1>
          <p className="text-xl/[30px] font-medium text-pretty text-muted-foreground">
            {page.description}
          </p>
        </header>
        <ContentsButton key={page.path} sections={page.sections} />
        {children}
        <NextPages page={page} />
      </main>
      <OnThisPage sections={page.sections} />
    </>
  )
}

function Sidebar() {
  const path = cleanPath(useLocation().pathname)
  const viewport = useRef<HTMLDivElement>(null)

  // The list can be taller than the window. Show the link of this page, and
  // leave the window itself where it is.
  useEffect(() => {
    const list = viewport.current
    const link = list?.querySelector("[aria-current=page]")
    if (!list || !link) return
    const listBox = list.getBoundingClientRect()
    const linkBox = link.getBoundingClientRect()
    if (linkBox.bottom > listBox.bottom)
      list.scrollTop += linkBox.bottom - listBox.bottom
    else if (linkBox.top < listBox.top)
      list.scrollTop -= listBox.top - linkBox.top
  }, [path])

  return (
    <nav aria-label="Docs" className="sticky top-26 self-start max-lg:hidden">
      <ScrollArea viewportRef={viewport} className="max-h-[calc(100svh-7rem)]">
        <div className="group/docs-list relative flex flex-col gap-6">
          <BlobIndicator active="[aria-current=page]" items="a" />
          <HoverHighlight items="a:not([aria-current=page])" />
          {docGroups.map((group) => (
            <div key={group}>
              <h2 className="type-small px-3 py-1.5 font-bold">{group}</h2>
              <ul className="flex flex-col gap-0.5">
                {docPages
                  .filter((page) => page.group === group)
                  .map((page) => (
                    <li key={page.path}>
                      <Link
                        to={page.path}
                        aria-current={page.path === path ? "page" : undefined}
                        className={cn(
                          "type-small relative block rounded-full px-3 py-1.5 font-bold text-muted-foreground inset-ring-ring outline-hidden transition-colors duration-150 hover:text-foreground focus-visible:inset-ring-2 aria-[current=page]:text-primary-soft-foreground",
                          // Until the sliding highlight is there.
                          "group-not-data-indicator/docs-list:aria-[current=page]:bg-[var(--primary-tint,color-mix(in_srgb,var(--primary)_20%,transparent))]"
                        )}
                      >
                        {page.title}
                      </Link>
                    </li>
                  ))}
              </ul>
            </div>
          ))}
        </div>
      </ScrollArea>
    </nav>
  )
}

/** The last section whose title has reached the top of the window. */
function useCurrentSection(sections: DocSection[]) {
  const [current, setCurrent] = useState(sections[0]?.id)

  useEffect(() => {
    const update = () => {
      const isAtEnd =
        window.innerHeight + window.scrollY >=
        document.documentElement.scrollHeight - 2
      const passed = sections.filter(({ id }) => {
        const top = document.getElementById(id)?.getBoundingClientRect().top
        return top !== undefined && top < 140
      })
      setCurrent((isAtEnd ? sections : passed).at(-1)?.id ?? sections[0]?.id)
    }
    update()
    window.addEventListener("scroll", update, { passive: true })
    window.addEventListener("resize", update)
    return () => {
      window.removeEventListener("scroll", update)
      window.removeEventListener("resize", update)
    }
  }, [sections])

  return current
}

function OnThisPage({ sections }: { sections: DocSection[] }) {
  const current = useCurrentSection(sections)

  return (
    <nav
      aria-labelledby="on-this-page"
      className="sticky top-26 flex flex-col gap-3 self-start max-xl:hidden"
    >
      <h2 id="on-this-page" className="type-small font-bold">
        On this page
      </h2>
      {/* The rail at the side, and the part of it that follows the reader. */}
      <ul className="relative flex flex-col before:absolute before:inset-y-0 before:start-0 before:w-0.75 before:rounded-full before:bg-border">
        <BlobIndicator
          as="li"
          active="[aria-current=location]"
          items="a"
          className="w-0.75 bg-primary"
        />
        {sections.map((section) => (
          <li key={section.id}>
            <Link
              to={`#${section.id}`}
              aria-current={section.id === current ? "location" : undefined}
              className={cn(
                "type-small block rounded-sm py-1.5 ps-4 text-muted-foreground hover:text-foreground aria-[current=location]:text-link",
                linkFocus
              )}
            >
              {section.title}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  )
}

/** Stands in for the list at the side on small screens. */
function ContentsButton({ sections }: { sections: DocSection[] }) {
  // Stays open after a press: closing it would move the page while it scrolls.
  return (
    <Collapsible className="rounded-[23px] bg-card xl:hidden">
      <CollapsibleTrigger className="h-11.5 w-full rounded-[23px] px-4 text-foreground!">
        On this page
      </CollapsibleTrigger>
      <CollapsibleContent>
        <ul className="flex flex-col px-4 pb-3">
          {sections.map((section) => (
            <li key={section.id}>
              <Link
                to={`#${section.id}`}
                className="type-small flex min-h-10 items-center text-muted-foreground"
              >
                {section.title}
              </Link>
            </li>
          ))}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  )
}

function NextPages({ page }: { page: DocPage }) {
  const index = docPages.indexOf(page)
  const previous = docPages[index - 1]
  const next = docPages[index + 1]
  const card = cn(
    "flex min-h-17.5 items-center gap-3 rounded-card bg-card px-5 py-4 hover:bg-accent",
    linkFocus
  )

  return (
    <nav aria-label="Other pages" className="grid gap-3 sm:grid-cols-2">
      {previous && (
        <Link to={previous.path} className={card}>
          <HugeiconsIcon
            icon={ArrowLeft01Icon}
            strokeWidth={2}
            aria-hidden
            className="size-5"
          />
          <span className="flex flex-col">
            <span className="type-caption text-muted-foreground">Previous</span>
            <span className="type-label">{previous.title}</span>
          </span>
        </Link>
      )}
      {next && (
        <Link
          to={next.path}
          className={cn(card, "justify-between sm:col-start-2")}
        >
          <span className="flex flex-col">
            <span className="type-caption text-muted-foreground">Next</span>
            <span className="type-label">{next.title}</span>
          </span>
          <HugeiconsIcon
            icon={ArrowRight01Icon}
            strokeWidth={2}
            aria-hidden
            className="size-5"
          />
        </Link>
      )}
    </nav>
  )
}

/** A part of the page. Its title is in docPages, under the same id. */
export function DocsSection({
  id,
  intro,
  children,
}: {
  id: string
  intro?: ReactNode
  children?: ReactNode
}) {
  const section = usePage().sections.find((section) => section.id === id)
  if (!section) throw new Error(`Section "${id}" is missing from docPages.`)

  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className="flex min-w-0 scroll-mt-20 flex-col gap-4 md:scroll-mt-26"
    >
      <div className="flex flex-col gap-1.5">
        <h2 id={`${id}-title`} className="type-h3">
          {section.title}
        </h2>
        {intro && <p className="type-body">{intro}</p>}
      </div>
      {children}
    </section>
  )
}
