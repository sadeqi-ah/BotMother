import type { ComponentProps, ReactNode } from "react"
import { HugeiconsIcon } from "@hugeicons/react"
import { ArrowLeft01Icon, ArrowRight01Icon } from "@hugeicons/core-free-icons"

import {
  Alert,
  AlertActions,
  AlertDescription,
  AlertTitle,
} from "@workspace/ui/components/alert"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@workspace/ui/components/alert-dialog"
import { Button } from "@workspace/ui/components/button"
import { Card } from "@workspace/ui/components/card"
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/dialog"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@workspace/ui/components/empty"
import { Item, ItemContent, ItemGroup } from "@workspace/ui/components/item"
import {
  PageHeader,
  PageHeaderActions,
  PageHeaderContent,
  PageHeaderDescription,
  PageHeaderTitle,
} from "@workspace/ui/components/page-header"
import { Skeleton } from "@workspace/ui/components/skeleton"

import { errorText } from "@/lib/error"

// The arrangements of CaratUI parts that several pages repeat. Nothing here has
// a look of its own: anything that needs one belongs in CaratUI.

export function PageTitle({
  title,
  description,
  actions,
}: {
  title: ReactNode
  description?: ReactNode
  actions?: ReactNode
}) {
  return (
    <PageHeader size="lg" className="px-1">
      <PageHeaderContent>
        <PageHeaderTitle dir="auto">{title}</PageHeaderTitle>
        {description && (
          <PageHeaderDescription>{description}</PageHeaderDescription>
        )}
      </PageHeaderContent>
      {actions && <PageHeaderActions>{actions}</PageHeaderActions>}
    </PageHeader>
  )
}

/** A title above a part of a page, with something small at its end. */
export function Section({
  title,
  action,
  children,
}: {
  title: ReactNode
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="flex min-w-0 flex-col gap-2">
      <div className="flex min-h-9 items-center justify-between gap-3 px-1">
        <h2 className="text-[17px]/5 font-bold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}

export function ErrorNotice({
  title,
  error,
  onRetry,
}: {
  title: string
  error: unknown
  onRetry?: () => void
}) {
  return (
    <Alert variant="destructive">
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription>{errorText(error)}</AlertDescription>
      {onRetry && (
        <AlertActions>
          <Button size="sm" variant="secondary" onClick={onRetry}>
            Retry
          </Button>
        </AlertActions>
      )}
    </Alert>
  )
}

export function EmptyCard({
  title,
  children,
}: {
  title: string
  children?: ReactNode
}) {
  return (
    <Card>
      <Empty>
        <EmptyHeader>
          <EmptyTitle>{title}</EmptyTitle>
          {children && <EmptyDescription>{children}</EmptyDescription>}
        </EmptyHeader>
      </Empty>
    </Card>
  )
}

export function LoadingRows({ rows = 6 }: { rows?: number }) {
  return (
    <ItemGroup aria-busy>
      {Array.from({ length: rows }, (_, i) => (
        <Item key={i} className="min-h-15">
          <Skeleton className="size-9 rounded-full" />
          <ItemContent>
            <Skeleton variant="text" className="w-32" />
            <Skeleton variant="text" className="w-48 max-w-full" />
          </ItemContent>
        </Item>
      ))}
    </ItemGroup>
  )
}

/**
 * Previous and next, for lists read with a cursor: nobody knows how many pages
 * there are, which is what CaratUI's Pagination needs.
 */
export function CursorPager({
  page,
  canPrev,
  canNext,
  busy,
  onPrev,
  onNext,
  leading,
}: {
  page: number
  canPrev: boolean
  canNext: boolean
  busy?: boolean
  onPrev: () => void
  onNext: () => void
  leading?: ReactNode
}) {
  if (!canPrev && !canNext && !leading) return null
  return (
    <div className="flex items-center justify-between gap-3 ps-4 text-[13px]/[18px] font-medium text-muted-foreground">
      <div className="flex items-center gap-3 tabular-nums">
        Page {page}
        {leading}
      </div>
      <div className="flex gap-1 text-foreground">
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label="Previous page"
          disabled={!canPrev || busy}
          onClick={onPrev}
        >
          <HugeiconsIcon
            icon={ArrowLeft01Icon}
            strokeWidth={2}
            className="rtl:-scale-x-100"
          />
        </Button>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label="Next page"
          disabled={!canNext || busy}
          onClick={onNext}
        >
          <HugeiconsIcon
            icon={ArrowRight01Icon}
            strokeWidth={2}
            className="rtl:-scale-x-100"
          />
        </Button>
      </div>
    </div>
  )
}

/** A window with a title, something to fill in, and buttons. */
export function FormDialog({
  open,
  onOpenChange,
  title,
  description,
  footer,
  children,
  className,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: ReactNode
  description?: ReactNode
  footer?: ReactNode
  children?: ReactNode
  className?: string
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={className}
        // React passes clicks on to where the window was opened from, which may
        // be a table row that opens on click.
        onClick={(event) => event.stopPropagation()}
        {...(!description && { "aria-describedby": undefined })}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        {children && <DialogBody>{children}</DialogBody>}
        {footer && <DialogFooter>{footer}</DialogFooter>}
      </DialogContent>
    </Dialog>
  )
}

/** Asks before something that is hard to undo. Stays open while it is done. */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  variant = "destructive",
  pending,
  disabled,
  onConfirm,
  children,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: ReactNode
  description: ReactNode
  confirmLabel: ReactNode
  variant?: ComponentProps<typeof Button>["variant"]
  pending?: boolean
  disabled?: boolean
  onConfirm: () => void
  children?: ReactNode
}) {
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => !pending && onOpenChange(next)}
    >
      <AlertDialogContent onClick={(event) => event.stopPropagation()}>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        {children}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <Button
            variant={variant}
            loading={pending}
            disabled={disabled}
            onClick={onConfirm}
          >
            {confirmLabel}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
