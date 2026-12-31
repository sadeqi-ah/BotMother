"use client"

import * as React from "react"

import { cn } from "@workspace/ui/lib/utils"
import { BlobIndicator } from "@workspace/ui/components/blob-indicator"
import { Button, buttonVariants } from "@workspace/ui/components/button"
import { HugeiconsIcon } from "@hugeicons/react"
import { ArrowLeft01Icon, ArrowRight01Icon } from "@hugeicons/core-free-icons"

// Always seven places, so the arrows stay under the pointer. Null is a gap.
function getPlaces(page: number, count: number): (number | null)[] {
  if (count <= 7) return Array.from({ length: count }, (_, i) => i + 1)
  if (page <= 4) return [1, 2, 3, 4, 5, null, count]
  if (page >= count - 3)
    return [1, null, count - 4, count - 3, count - 2, count - 1, count]
  return [1, null, page - 1, page, page + 1, null, count]
}

/**
 * Goes through pages. On phones it only has the arrows and which page this is.
 * With getHref the pages are links, which also open in a new tab.
 */
function Pagination({
  className,
  page,
  count,
  onPageChange,
  getHref,
  compact = false,
  locale = "en-US",
  previousLabel = "Previous page",
  nextLabel = "Next page",
  formatPage = (page) => `Page ${page}`,
  formatStatus = (page, count) => `Page ${page} of ${count}`,
  ...props
}: Omit<React.ComponentProps<"nav">, "children"> & {
  /** From 1. */
  page: number
  /** How many pages there are. */
  count: number
  onPageChange?: (page: number) => void
  getHref?: (page: number) => string
  /** The short form for phones, on any screen. For narrow columns. */
  compact?: boolean
  /** The language of the numbers. */
  locale?: string
  previousLabel?: string
  nextLabel?: string
  formatPage?: (page: number) => string
  formatStatus?: (page: number, count: number) => string
}) {
  if (count < 2) return null

  const numbers = new Intl.NumberFormat(locale)

  const go = (event: React.MouseEvent, to: number) => {
    // Lets people open a link in a new tab.
    if (event.metaKey || event.ctrlKey || event.shiftKey || !onPageChange)
      return
    event.preventDefault()
    if (to !== page) onPageChange(to)
  }

  const arrow = (to: number, label: string, icon: React.ReactNode) => {
    const isOff = to < 1 || to > count
    return getHref && !isOff ? (
      <Button asChild size="icon-sm" variant="ghost">
        <a
          href={getHref(to)}
          aria-label={label}
          onClick={(event) => go(event, to)}
        >
          {icon}
        </a>
      </Button>
    ) : (
      <Button
        type="button"
        size="icon-sm"
        variant="ghost"
        aria-label={label}
        disabled={isOff}
        onClick={(event) => go(event, to)}
      >
        {icon}
      </Button>
    )
  }

  return (
    <nav
      data-slot="pagination"
      aria-label="Pagination"
      className={cn(
        "flex items-center gap-1 text-[15px]/5 font-bold tabular-nums max-sm:w-full max-sm:justify-between",
        compact && "w-full justify-between",
        className
      )}
      {...props}
    >
      {arrow(
        page - 1,
        previousLabel,
        <HugeiconsIcon
          icon={ArrowLeft01Icon}
          strokeWidth={2}
          aria-hidden
          className="rtl:-scale-x-100"
        />
      )}
      <span className={cn(!compact && "sm:hidden")}>
        {formatStatus(page, count)}
      </span>
      <ul
        className={cn(
          "group/pagination relative flex gap-0.5 max-sm:hidden",
          compact && "hidden"
        )}
      >
        <BlobIndicator as="li" active="[aria-current=page]" items="li" />
        {getPlaces(page, count).map((place, index) => {
          if (place === null)
            return (
              <li
                key={index}
                aria-hidden
                className="flex size-10 items-center justify-center text-muted-foreground"
              >
                …
              </li>
            )
          const pageProps = {
            "data-slot": "pagination-page",
            "aria-label": formatPage(place),
            "aria-current": place === page ? ("page" as const) : undefined,
            onClick: (event: React.MouseEvent) => go(event, place),
            className: cn(
              buttonVariants({ variant: "ghost" }),
              "size-10 px-0 text-[15px]/5",
              "aria-[current=page]:bg-transparent aria-[current=page]:text-[color:var(--primary-tint-foreground,var(--primary))]",
              "group-not-data-indicator/pagination:aria-[current=page]:bg-[var(--primary-tint,color-mix(in_srgb,var(--primary)_20%,transparent))]"
            ),
          }
          return (
            <li key={index}>
              {getHref ? (
                <a href={getHref(place)} {...pageProps}>
                  {numbers.format(place)}
                </a>
              ) : (
                <button type="button" {...pageProps}>
                  {numbers.format(place)}
                </button>
              )}
            </li>
          )
        })}
      </ul>
      {arrow(
        page + 1,
        nextLabel,
        <HugeiconsIcon
          icon={ArrowRight01Icon}
          strokeWidth={2}
          aria-hidden
          className="rtl:-scale-x-100"
        />
      )}
    </nav>
  )
}

/**
 * Previous, next and the number of this page. For lists that do not know how
 * many pages there are, because the server only says what comes next.
 */
function Pager({
  className,
  page,
  hasPrevious = page > 1,
  hasNext,
  onPageChange,
  getHref,
  loading = false,
  locale = "en-US",
  previousLabel = "Previous page",
  nextLabel = "Next page",
  formatPage = (page) => `Page ${new Intl.NumberFormat(locale).format(page)}`,
  ...props
}: Omit<React.ComponentProps<"nav">, "children"> & {
  /** From 1. */
  page: number
  hasPrevious?: boolean
  hasNext: boolean
  onPageChange?: (page: number) => void
  getHref?: (page: number) => string
  /** Presses wait while a page is on its way, since only then its neighbors are known. */
  loading?: boolean
  /** The language of the number. */
  locale?: string
  previousLabel?: string
  nextLabel?: string
  formatPage?: (page: number) => string
}) {
  // It stays a button that can have the focus when it is off, or the keyboard
  // would lose its place on the last page.
  const arrow = (
    to: number,
    isOn: boolean,
    label: string,
    icon: React.ReactNode
  ) => {
    const isLink = getHref && isOn
    const Comp = (isLink ? "a" : "button") as "button"
    return (
      <Button asChild size="icon-sm" variant="secondary" className="size-9">
        <Comp
          {...(isLink ? { href: getHref(to) } : { type: "button" })}
          aria-label={label}
          aria-disabled={!isOn || undefined}
          onClick={(event) => {
            if (!isOn || loading) return event.preventDefault()
            if (event.metaKey || event.ctrlKey || event.shiftKey) return
            if (!onPageChange) return
            event.preventDefault()
            onPageChange(to)
          }}
        >
          {icon}
        </Comp>
      </Button>
    )
  }

  return (
    <nav
      data-slot="pager"
      aria-label="Pagination"
      className={cn(
        "flex items-center gap-3 text-[15px]/5 font-bold tabular-nums",
        className
      )}
      {...props}
    >
      <span role="status" className="me-auto">
        {formatPage(page)}
      </span>
      {arrow(
        page - 1,
        hasPrevious,
        previousLabel,
        <HugeiconsIcon
          icon={ArrowLeft01Icon}
          strokeWidth={2}
          aria-hidden
          className="rtl:-scale-x-100"
        />
      )}
      {arrow(
        page + 1,
        hasNext,
        nextLabel,
        <HugeiconsIcon
          icon={ArrowRight01Icon}
          strokeWidth={2}
          aria-hidden
          className="rtl:-scale-x-100"
        />
      )}
    </nav>
  )
}

export { Pager, Pagination }
