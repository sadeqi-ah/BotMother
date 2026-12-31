import type { SavedSchema } from "./api"

/** The steps of the connect wizard, by the name they have in the URL. */
export const connectSteps = [
  "register",
  "connect",
  "import",
  "dry-run",
  "activate",
] as const

export type ConnectStep = (typeof connectSteps)[number]

type Staged = Pick<SavedSchema, "valid" | "dry_run_ok"> | null

/** The last step whose conditions are met: a dry run needs a valid schema, and
 * activation needs a dry run that passed. */
function lastOpenStep(staged: Staged): ConnectStep {
  if (!staged?.valid) return "import"
  return staged.dry_run_ok ? "activate" : "dry-run"
}

/** The step to show for the one in the URL. Without one it continues where the
 * person stopped. */
export function openStep(
  wanted: string | undefined,
  staged: Staged
): ConnectStep {
  const last = lastOpenStep(staged)
  const index = connectSteps.findIndex((step) => step === wanted)
  if (index < 0) return staged ? last : "connect"
  return connectSteps[Math.min(index, connectSteps.indexOf(last))]
}
