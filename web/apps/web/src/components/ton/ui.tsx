import type { ComponentProps, ReactNode } from "react"
import { HugeiconsIcon } from "@hugeicons/react"
import {
  Alert02Icon,
  ArrowLeft01Icon,
  Cancel01Icon,
} from "@hugeicons/core-free-icons"

import { Button } from "@workspace/ui/components/button"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@workspace/ui/components/dialog"
import { cn } from "@workspace/ui/lib/utils"

import { ApiError } from "@/lib/api"
import type { IconData } from "@/lib/icons"

// Shared building blocks for the TON-style pages (Figma: "Components · Forms &
// Tables"). Visuals live in styles/ton.css; these only fix the markup.

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: ReactNode
  subtitle?: ReactNode
  actions?: ReactNode
}) {
  return (
    <header className="flex flex-wrap items-center gap-3 px-1">
      <div className="min-w-0 flex-1">
        <h1 className="ton-title truncate">{title}</h1>
        {subtitle && <p className="ton-subtitle mt-0.5 truncate">{subtitle}</p>}
      </div>
      {actions && (
        <div className="flex shrink-0 items-center gap-2">{actions}</div>
      )}
    </header>
  )
}

type Tone = "primary" | "secondary" | "ghost" | "danger"

export function TonButton({
  tone = "secondary",
  size = "m",
  icon,
  loading,
  disabled,
  className,
  children,
  ...props
}: Omit<ComponentProps<typeof Button>, "variant" | "size"> & {
  tone?: Tone
  size?: "m" | "s" | "l"
  icon?: IconData
  /** Shows a spinner in place of the icon and blocks clicks. */
  loading?: boolean
}) {
  return (
    <Button
      variant="ghost"
      data-tone={tone}
      data-size={size}
      aria-busy={loading || undefined}
      disabled={disabled || loading}
      className={cn("ton-btn", className)}
      {...props}
    >
      {loading ? (
        <TonSpinner size={size === "s" ? 14 : 18} label="Working" />
      ) : (
        icon && <HugeiconsIcon icon={icon} data-icon="inline-start" />
      )}
      {children}
    </Button>
  )
}

export function Tag({
  tone,
  children,
}: {
  tone: "green" | "amber" | "red" | "blue"
  children: ReactNode
}) {
  return (
    <span className="ton-tag" data-tone={tone}>
      {children}
    </span>
  )
}

export function Switch({
  checked,
  onChange,
  disabled,
  label,
}: {
  checked: boolean
  onChange: (v: boolean) => void
  disabled?: boolean
  label: string
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="ton-switch"
    />
  )
}

/** "Page N" on the left, Previous / Next on the right. Renders nothing for a
 * single page, unless `leading` (e.g. a page-size picker) is given. */
export function Pager({
  page,
  canPrev,
  canNext,
  busy,
  onPrev,
  onNext,
  leading,
}: {
  leading?: ReactNode
  page: number
  canPrev: boolean
  canNext: boolean
  busy?: boolean
  onPrev: () => void
  onNext: () => void
}) {
  if (!canPrev && !canNext && !leading) return null
  return (
    <div className="flex items-center justify-between px-1">
      <div className="flex items-center gap-3">
        <span className="text-xs text-[var(--ton-text-2)]">Page {page}</span>
        {leading}
      </div>
      <div className="flex items-center gap-2">
        <TonButton
          size="s"
          icon={ArrowLeft01Icon}
          onClick={onPrev}
          disabled={!canPrev || busy}
        >
          Previous
        </TonButton>
        <TonButton size="s" onClick={onNext} disabled={!canNext || busy}>
          Next
        </TonButton>
      </div>
    </div>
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
    <div className="ton-card px-6 py-14 text-center">
      <div className="text-[15px] font-semibold">{title}</div>
      {children && (
        <p className="mx-auto mt-1 max-w-sm text-sm text-[var(--ton-text-2)]">
          {children}
        </p>
      )}
    </div>
  )
}

export function ErrorCard({
  title,
  error,
  onRetry,
}: {
  title: string
  error: unknown
  onRetry?: () => void
}) {
  return (
    <div className="ton-notice items-center" data-tone="red">
      <HugeiconsIcon icon={Alert02Icon} />
      <div className="min-w-0 flex-1">
        <div className="font-semibold">{title}</div>
        <div className="text-[var(--ton-text-2)]">
          {error instanceof ApiError ? error.message : "Please try again."}
        </div>
      </div>
      {onRetry && (
        <TonButton size="s" onClick={onRetry}>
          Retry
        </TonButton>
      )}
    </div>
  )
}

export function SkeletonRows({
  rows = 6,
  height = 44,
}: {
  rows?: number
  height?: number
}) {
  return (
    <div className="ton-card overflow-hidden py-1" aria-busy>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center px-4" style={{ height }}>
          <div
            className="ton-skeleton h-3"
            style={{ width: `${55 + ((i * 17) % 35)}%` }}
          />
        </div>
      ))}
    </div>
  )
}

/**
 * TON dialog shell (Figma: Dialogs). Header = optional round icon, title,
 * description and optional close; body; right-aligned actions.
 */
export function TonDialog({
  open,
  onOpenChange,
  title,
  description,
  icon,
  tone = "blue",
  closable = false,
  footer,
  children,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: ReactNode
  description?: ReactNode
  icon?: IconData
  tone?: "blue" | "red"
  closable?: boolean
  footer?: ReactNode
  children?: ReactNode
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Row actions sit inside clickable table rows: keep clicks from bubbling. */}
      <DialogContent
        showCloseButton={false}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="ton-dialog__head">
          <span aria-hidden />
          <div className="min-w-0 pt-1.5 text-center">
            {icon && (
              <span className="ton-dialog__icon mb-3" data-tone={tone}>
                <HugeiconsIcon icon={icon} className="size-7" />
              </span>
            )}
            <DialogTitle>{title}</DialogTitle>
            {description && (
              <DialogDescription className="mt-1">
                {description}
              </DialogDescription>
            )}
          </div>
          {closable ? (
            <DialogClose className="ton-dialog__close" aria-label="Close">
              <HugeiconsIcon icon={Cancel01Icon} className="size-[18px]" />
            </DialogClose>
          ) : (
            <span aria-hidden />
          )}
        </div>
        {children && (
          <div className="flex min-w-0 flex-col gap-4">{children}</div>
        )}
        {footer && <div className="ton-dialog__footer">{footer}</div>}
      </DialogContent>
    </Dialog>
  )
}

// ── Kit pieces the wallet never showed (designed to its tokens) ──────────

// Ring spinner. Inherits currentColor, so inside a button it takes the
// button's text colour; elsewhere it is accent.
export function TonSpinner({
  size = 20,
  label = "Loading",
  className,
}: {
  size?: number
  label?: string
  className?: string
}) {
  return (
    <span
      role="status"
      aria-label={label}
      className={cn("ton-spinner", className)}
      style={{ width: size, height: size }}
    />
  )
}

// Grouped single-choice list (wallet settings style): a native radio per row,
// so arrow keys, focus and form submission behave like any radio group.
export function RadioList<T extends string>({
  name,
  value,
  onChange,
  options,
  ariaLabel,
  disabled,
}: {
  name: string
  value: T
  onChange: (v: T) => void
  options: { value: T; label: ReactNode; description?: ReactNode }[]
  ariaLabel?: string
  disabled?: boolean
}) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className="ton-card ton-radiolist"
    >
      {options.map((o) => (
        <label
          key={o.value}
          className="ton-radiolist__row"
          data-disabled={disabled || undefined}
        >
          <input
            type="radio"
            className="ton-radio"
            name={name}
            value={o.value}
            checked={o.value === value}
            disabled={disabled}
            onChange={() => onChange(o.value)}
          />
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-semibold">{o.label}</span>
            {o.description && (
              <span className="block text-[13px] text-[var(--tk-gray-2)]">
                {o.description}
              </span>
            )}
          </span>
        </label>
      ))}
    </div>
  )
}

// Activity row (wallet asset-row geometry): 40px tinted icon, title and
// subtitle on the left, value and meta right-aligned. Rows draw their own
// inset separator; pass divider={false} for the last row of a group.
export function ActivityRow({
  icon,
  tone = "blue",
  title,
  subtitle,
  value,
  meta,
  divider = true,
  onClick,
}: {
  icon: IconData
  tone?: "blue" | "green" | "red" | "yellow" | "neutral"
  title: ReactNode
  subtitle?: ReactNode
  value?: ReactNode
  meta?: ReactNode
  divider?: boolean
  onClick?: () => void
}) {
  const Tag = onClick ? "button" : "div"
  return (
    <Tag
      type={onClick ? "button" : undefined}
      onClick={onClick}
      className="ton-activity"
      data-divider={divider || undefined}
    >
      <span className="ton-activity__icon" data-tone={tone}>
        <HugeiconsIcon icon={icon} className="size-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-semibold">
          {title}
        </span>
        {subtitle && (
          <span className="block truncate text-[13px] text-[var(--tk-gray-2)]">
            {subtitle}
          </span>
        )}
      </span>
      {(value != null || meta) && (
        <span className="shrink-0 text-right">
          {value != null && (
            <span className="ton-num block text-[15px] font-semibold">
              {value}
            </span>
          )}
          {meta && (
            <span className="block text-[13px] text-[var(--tk-gray-2)] tabular-nums">
              {meta}
            </span>
          )}
        </span>
      )}
    </Tag>
  )
}

export function ActivityDay({ children }: { children: ReactNode }) {
  return <div className="ton-activity__day">{children}</div>
}
