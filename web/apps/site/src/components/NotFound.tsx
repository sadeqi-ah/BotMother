import { Link } from "react-router-dom"

import { Button } from "@workspace/ui/components/button"

export function NotFound() {
  return (
    <main className="mx-auto flex w-full max-w-7xl flex-col items-center gap-4 px-5 py-32 text-center">
      <h1 className="type-h1">This page does not exist</h1>
      <p className="type-lead">The address may be old, or have a typo in it.</p>
      <Button asChild className="mt-4">
        <Link to="/docs/install">Open the docs</Link>
      </Button>
    </main>
  )
}
