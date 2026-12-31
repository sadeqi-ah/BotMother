import type { ReactNode } from "react"
import { Link } from "react-router-dom"

/** A link to another page, inside a sentence. */
export function DocLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link
      to={to}
      className="rounded-sm font-bold text-link underline-offset-2 outline-offset-2 outline-ring hover:underline focus-visible:outline-2"
    >
      {children}
    </Link>
  )
}
