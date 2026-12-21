import { useLayoutEffect, useRef, useState, type ReactNode } from "react"

export interface SegmentedOption<T extends string> {
  value: T
  label: ReactNode
}

// Segmented tabs with a clip-path indicator (wallet.ton.org style). The row is
// rendered twice: the real, clickable row in gray, and an aria-hidden copy in
// accent colours on an accent wash laid exactly on top. The copy is clipped to
// the active tab's box, so moving the selection only animates `clip-path` —
// text colour and pill shape change together with no per-frame measuring.
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  variant = "plain",
  className = "",
}: {
  options: SegmentedOption<T>[]
  value: T
  onChange: (v: T) => void
  ariaLabel?: string
  variant?: "plain" | "bar"
  className?: string
}) {
  const rootRef = useRef<HTMLDivElement>(null)
  const itemRefs = useRef(new Map<T, HTMLButtonElement>())
  const [clip, setClip] = useState<{ l: string; r: string; w: number } | null>(null)
  const [ready, setReady] = useState(false)

  useLayoutEffect(() => {
    const root = rootRef.current
    const update = () => {
      const el = itemRefs.current.get(value)
      if (!root || !el) return
      const w = root.scrollWidth
      const l = (el.offsetLeft / w) * 100
      const r = ((w - el.offsetLeft - el.offsetWidth) / w) * 100
      setClip({ l: `${l}%`, r: `${r}%`, w })
      if (root.scrollWidth > root.clientWidth) el.scrollIntoView({ block: "nearest", inline: "nearest" })
    }
    update()
    const ro = new ResizeObserver(update)
    if (root) ro.observe(root)
    itemRefs.current.forEach((el) => ro.observe(el))
    return () => ro.disconnect()
  }, [value, options])

  // Enable the transition only after the first placement.
  useLayoutEffect(() => {
    if (!clip || ready) return
    const id = requestAnimationFrame(() => setReady(true))
    return () => cancelAnimationFrame(id)
  }, [clip, ready])

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return
    e.preventDefault()
    const i = options.findIndex((o) => o.value === value)
    const next = options[(i + (e.key === "ArrowRight" ? 1 : -1) + options.length) % options.length]
    onChange(next.value)
    itemRefs.current.get(next.value)?.focus()
  }

  return (
    <div
      ref={rootRef}
      role="tablist"
      aria-label={ariaLabel}
      className={`ton-seg ${className}`}
      data-variant={variant}
      data-ready={ready}
      style={clip ? ({ "--seg-l": clip.l, "--seg-r": clip.r } as React.CSSProperties) : undefined}
      onKeyDown={onKeyDown}
    >
      {options.map((o) => (
        <button
          key={o.value}
          ref={(el) => {
            if (el) itemRefs.current.set(o.value, el)
            else itemRefs.current.delete(o.value)
          }}
          type="button"
          role="tab"
          aria-selected={o.value === value}
          tabIndex={o.value === value ? 0 : -1}
          className="ton-seg__item"
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
      <div aria-hidden className="ton-seg__overlay" style={clip ? { width: clip.w } : undefined}>
        {options.map((o) => (
          <span key={o.value} className="ton-seg__item">
            {o.label}
          </span>
        ))}
      </div>
    </div>
  )
}
