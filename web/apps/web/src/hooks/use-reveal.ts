import { useEffect, useRef } from "react"

// useReveal adds the `is-revealed` class one frame after mount so the
// transitions.dev reveal snippets (texts-reveal, skeleton-reveal) play their
// entrance. Honors prefers-reduced-motion via the CSS guard.
export function useReveal<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const id = requestAnimationFrame(() => el.classList.add("is-revealed"))
    return () => cancelAnimationFrame(id)
  }, [])
  return ref
}
