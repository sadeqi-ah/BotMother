import { useMemo } from "react"

function randomKey(): string {
  // randomUUID needs a secure context; a panel served over plain http on a LAN
  // address falls back to getRandomValues (available everywhere).
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID()
  const b = crypto.getRandomValues(new Uint8Array(16))
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("")
}

export interface KeyMinter {
  keyFor(body: unknown): string
  reset(): void
}

/**
 * Idempotency key for one write "attempt" (brief §8: X-Idempotency-Key is
 * required for writes and actions). The same key is reused for as long as the
 * caller re-submits the *same* body — a double click, or Retry after a timeout —
 * so the bot runs the write once. Changing the body (fixing a form after a
 * validation error) mints a new key, because the bot rejects a reused key with
 * a different request. Call `reset()` when a dialog opens and after success.
 */
export function createKeyMinter(mint: () => string = randomKey): KeyMinter {
  let last: { fingerprint: string; key: string } | null = null
  return {
    keyFor(body) {
      const fingerprint = JSON.stringify(body ?? null)
      if (last?.fingerprint !== fingerprint) {
        last = { fingerprint, key: mint() }
      }
      return last.key
    },
    reset() {
      last = null
    },
  }
}

/** createKeyMinter scoped to a component's lifetime. */
export function useIdempotencyKey(): KeyMinter {
  return useMemo(() => createKeyMinter(), [])
}
