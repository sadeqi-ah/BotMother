import assert from "node:assert/strict"
import { test } from "node:test"

import { updateSchema } from "./updateSchema.ts"

function fake(valid: boolean, ok: boolean) {
  const calls: string[] = []
  return {
    calls,
    api: {
      stageSchema: async () => {
        calls.push("stage")
        const errors = valid
          ? null
          : [{ pointer: "bot_id", message: "required" }]
        return {
          schema_id: "s",
          version: 2,
          hash: "h",
          source: "remote",
          valid,
          validation: { errors, warnings: null },
        }
      },
      dryRun: async () => {
        calls.push("dry-run")
        const row = { reached: true, row_count: 1 }
        return {
          ok,
          resources: [
            { id: "users", rows_ok: true, ...row },
            {
              id: "plans",
              rows_ok: ok,
              error: ok ? undefined : "bot returned non-200",
              ...row,
            },
          ],
        }
      },
      activate: async () => calls.push("activate"),
    },
  }
}

test("a good schema is fetched, tested, then activated", async () => {
  const f = fake(true, true)
  const steps: string[] = []
  assert.deepEqual(await updateSchema(f.api, "b", (s) => steps.push(s)), [])
  assert.deepEqual(f.calls, ["stage", "dry-run", "activate"])
  assert.deepEqual(steps, ["fetch", "test", "activate"])
})

test("an invalid schema or a failed dry run is never activated", async () => {
  const bad = fake(false, true)
  assert.deepEqual(await updateSchema(bad.api, "b", () => {}), [
    { where: "bot_id", message: "required" },
  ])
  assert.deepEqual(bad.calls, ["stage"])

  const broken = fake(true, false)
  assert.deepEqual(await updateSchema(broken.api, "b", () => {}), [
    { where: "plans", message: "bot returned non-200" },
  ])
  assert.deepEqual(broken.calls, ["stage", "dry-run"])
})
