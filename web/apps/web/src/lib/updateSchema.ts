import type { DryRunResult, StagedSchema } from "./api"

export type UpdateStep = "fetch" | "test" | "activate"

interface SchemaApi {
  stageSchema: (id: string) => Promise<StagedSchema>
  dryRun: (id: string, schemaId: string) => Promise<DryRunResult>
  activate: (id: string, schemaId: string) => Promise<unknown>
}

export interface SchemaProblem {
  where: string
  message: string
}

/** Fetches the bot's current schema, tests it and makes it live. Returns the
 * problems that stopped it; an empty list means it is active. Until the last
 * step nothing changes, so a failure leaves the old schema in use. */
export async function updateSchema(
  api: SchemaApi,
  botId: string,
  onStep: (step: UpdateStep) => void
): Promise<SchemaProblem[]> {
  onStep("fetch")
  const staged = await api.stageSchema(botId)
  if (!staged.valid)
    return (staged.validation.errors ?? []).map((e) => ({
      where: e.pointer,
      message: e.message,
    }))

  onStep("test")
  const run = await api.dryRun(botId, staged.schema_id)
  if (!run.ok)
    return run.resources
      .filter((r) => !r.rows_ok)
      .map((r) => ({ where: r.id, message: r.error || "failed" }))

  onStep("activate")
  await api.activate(botId, staged.schema_id)
  return []
}
