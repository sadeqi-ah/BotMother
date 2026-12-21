import { useRef, type ReactNode } from "react"
import { HugeiconsIcon } from "@hugeicons/react"

import type { IconData } from "@/lib/icons"

export interface SlideItem {
  key: string
  label: ReactNode
  description?: ReactNode
  icon?: IconData
  /** Replaces the icon (avatars in the bot / tenant lists). */
  leading?: ReactNode
  trailing?: ReactNode
  tone?: "accent" | "danger"
  disabled?: boolean
  title?: string
  onSelect: () => void
}

// Grouped list (wallet settings / sidebar style). Rows run edge to edge inside a
// .ton-card; the active row gets the surface tint and accent colour. Arrow keys
// move focus between enabled rows.
export function SlideMenu({
  items,
  activeKey,
  compact = false,
  className = "",
  ariaLabel,
}: {
  items: SlideItem[]
  activeKey?: string | null
  compact?: boolean
  className?: string
  ariaLabel?: string
}) {
  const rowRefs = useRef(new Map<string, HTMLButtonElement>())

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return
    const enabled = items.filter((it) => !it.disabled)
    if (enabled.length === 0) return
    e.preventDefault()
    const cur = enabled.findIndex((it) => rowRefs.current.get(it.key) === document.activeElement)
    const step = e.key === "ArrowDown" ? 1 : -1
    const next = enabled[(cur + step + enabled.length) % enabled.length]
    rowRefs.current.get(next.key)?.focus()
  }

  return (
    <div
      role="menu"
      aria-label={ariaLabel}
      className={`ton-menu ${className}`}
      data-compact={compact}
      onKeyDown={onKeyDown}
    >
      {items.map((it) => (
        <button
          key={it.key}
          ref={(el) => {
            if (el) rowRefs.current.set(it.key, el)
            else rowRefs.current.delete(it.key)
          }}
          type="button"
          role="menuitem"
          title={it.title}
          disabled={it.disabled}
          aria-current={it.key === activeKey ? "page" : undefined}
          className="ton-menu__item"
          data-active={it.key === activeKey}
          data-tone={it.tone}
          onClick={it.onSelect}
        >
          {it.leading ? (
            <span data-leading className="flex flex-none">
              {it.leading}
            </span>
          ) : (
            it.icon && <HugeiconsIcon icon={it.icon} strokeWidth={1.6} className="ton-menu__icon" />
          )}
          <span className={`ton-menu__body ${it.description ? "py-2.5" : ""}`}>
            <span className="min-w-0 flex-1">
              <span className="ton-menu__label block">{it.label}</span>
              {it.description && <span className="ton-menu__desc block truncate">{it.description}</span>}
            </span>
            {it.trailing != null && <span className="ton-menu__trailing">{it.trailing}</span>}
          </span>
        </button>
      ))}
    </div>
  )
}
