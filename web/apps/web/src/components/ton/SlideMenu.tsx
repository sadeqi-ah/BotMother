import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from "react"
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

interface Edges {
  top: number
  bottom: number
}

// SlideMenu: grouped list with ONE shared active pill and ONE hover pill behind
// the rows (Figma "Motion · Slide blob"). Both pills are measured from the
// target row (offsetTop / offsetHeight), so compact rows, "Show N more" and
// scrolling need no special cases. The active pill animates its two edges with
// a lag (see .ton-menu__blob in ton.css) — that lag is the whole "blob" feel.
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
  const rootRef = useRef<HTMLDivElement>(null)
  const rowRefs = useRef(new Map<string, HTMLButtonElement>())
  const lastActive = useRef<Edges | null>(null)
  const [active, setActive] = useState<Edges | null>(null)
  const [dir, setDir] = useState<"up" | "down">("down")
  const [ready, setReady] = useState(false)
  const [hoverKey, setHoverKey] = useState<string | null>(null)
  const [hover, setHover] = useState<Edges | null>(null)

  const measure = useCallback((key: string | null | undefined): Edges | null => {
    const root = rootRef.current
    const row = key ? rowRefs.current.get(key) : undefined
    if (!root || !row) return null
    const top = row.offsetTop
    return { top, bottom: root.offsetHeight - (top + row.offsetHeight) }
  }, [])

  // Re-measure on key change and whenever the menu resizes (expand/collapse,
  // density switch, font load).
  useLayoutEffect(() => {
    const update = () => {
      const next = measure(activeKey)
      const prev = lastActive.current
      if (prev && next && next.top !== prev.top) setDir(next.top > prev.top ? "down" : "up")
      lastActive.current = next
      setActive(next)
      setHover(measure(hoverKey))
    }
    update()
    const ro = new ResizeObserver(update)
    if (rootRef.current) ro.observe(rootRef.current)
    return () => ro.disconnect()
  }, [activeKey, hoverKey, items, measure])

  // First placement must not animate from 0; enable transitions a frame later.
  useLayoutEffect(() => {
    if (!active || ready) return
    const id = requestAnimationFrame(() => setReady(true))
    return () => cancelAnimationFrame(id)
  }, [active, ready])

  const hoverVisible = !!hover && !!hoverKey && hoverKey !== activeKey
  // Hide the inset divider on every covered row and on the row above it, so a
  // line never crosses a pill.
  const covered = new Set<number>()
  items.forEach((it, i) => {
    if (it.key === activeKey || (hoverVisible && it.key === hoverKey)) {
      covered.add(i)
      covered.add(i - 1)
    }
  })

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
      ref={rootRef}
      role="menu"
      aria-label={ariaLabel}
      className={`ton-menu ${className}`}
      data-compact={compact}
      onMouseLeave={() => setHoverKey(null)}
      onKeyDown={onKeyDown}
    >
      {active && (
        <span
          aria-hidden
          className="ton-menu__blob"
          data-kind="active"
          data-ready={ready}
          data-dir={dir}
          style={{ top: active.top, bottom: active.bottom }}
        />
      )}
      {hover && (
        <span
          aria-hidden
          className="ton-menu__blob"
          data-kind="hover"
          data-visible={hoverVisible}
          style={{ top: hover.top, bottom: hover.bottom }}
        />
      )}

      {items.map((it, i) => (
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
          data-nodivider={covered.has(i)}
          onMouseEnter={() => !it.disabled && setHoverKey(it.key)}
          onFocus={() => setHoverKey(it.key)}
          onClick={it.onSelect}
        >
          {it.leading ??
            (it.icon && <HugeiconsIcon icon={it.icon} strokeWidth={1.5} className="ton-menu__icon" />)}
          <span className={`ton-menu__body ${it.description ? "py-2.5" : ""}`}>
            <span className="min-w-0 flex-1">
              <span className="ton-menu__label block">{it.label}</span>
              {it.description && (
                <span className="block truncate text-xs text-[var(--ton-text-2)]">{it.description}</span>
              )}
            </span>
            {it.trailing != null && <span className="ton-menu__trailing">{it.trailing}</span>}
          </span>
        </button>
      ))}
    </div>
  )
}
