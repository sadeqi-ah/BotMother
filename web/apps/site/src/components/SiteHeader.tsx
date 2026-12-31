import { useState } from "react"
import { Github01Icon, Search01Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { Link, useLocation } from "react-router-dom"

import { Button } from "@workspace/ui/components/button"
import {
  TopNav,
  TopNavActions,
  TopNavLink,
  TopNavLinks,
  TopNavMore,
} from "@workspace/ui/components/top-nav"

import { BrandLink } from "@/components/Brand"
import { DocsSearch } from "@/components/DocsSearch"
import { ThemeButton } from "@/components/ThemeButton"
import { cleanPath, docPages, REPO_URL } from "@/lib/pages"

export function SiteHeader() {
  const path = cleanPath(useLocation().pathname)
  const [searching, setSearching] = useState(false)

  return (
    <TopNav brand={<BrandLink />}>
      <TopNavLinks>
        <TopNavLink
          asChild
          active={
            path.startsWith("/docs/") &&
            path !== "/docs/schema" &&
            path !== "/docs/go-sdk"
          }
        >
          <Link to="/docs/install">Docs</Link>
        </TopNavLink>
        <TopNavLink asChild active={path === "/docs/schema"}>
          <Link to="/docs/schema">Schema</Link>
        </TopNavLink>
        <TopNavLink asChild active={path === "/docs/go-sdk"}>
          <Link to="/docs/go-sdk">Go SDK</Link>
        </TopNavLink>
        <TopNavMore>
          <li className="type-caption px-3 pt-5 pb-1.5 font-semibold text-muted-foreground">
            All pages
          </li>
          {docPages.map((page) => (
            <TopNavLink key={page.path} asChild active={path === page.path}>
              <Link to={page.path}>{page.title}</Link>
            </TopNavLink>
          ))}
        </TopNavMore>
      </TopNavLinks>
      <TopNavActions className="gap-1">
        <button
          type="button"
          onClick={() => setSearching(true)}
          className="type-small me-2 flex h-10 w-58 cursor-pointer items-center gap-2 rounded-field bg-field-page px-3.5 text-muted-foreground inset-ring-ring outline-hidden transition-colors duration-150 hover:text-foreground focus-visible:inset-ring-2 max-lg:hidden"
        >
          <HugeiconsIcon
            icon={Search01Icon}
            strokeWidth={2}
            aria-hidden
            className="size-4.5"
          />
          <span className="flex-1 text-start">Search docs</span>
          <kbd aria-hidden className="type-caption font-sans">
            /
          </kbd>
        </button>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label="Search docs"
          onClick={() => setSearching(true)}
          className="lg:hidden"
        >
          <HugeiconsIcon
            icon={Search01Icon}
            strokeWidth={2}
            aria-hidden
            className="size-5"
          />
        </Button>
        <Button
          asChild
          size="icon-sm"
          variant="ghost"
          className="max-sm:hidden"
        >
          <a href={REPO_URL} aria-label="BotMother on GitHub">
            <HugeiconsIcon
              icon={Github01Icon}
              strokeWidth={2}
              aria-hidden
              className="size-5"
            />
          </a>
        </Button>
        <ThemeButton />
      </TopNavActions>
      <DocsSearch open={searching} onOpenChange={setSearching} />
    </TopNav>
  )
}
