import { test } from "node:test"
import assert from "node:assert/strict"

import { schemaDefaults, withDefaults } from "./schemaDefaults.ts"
import type { JSONSchemaObject } from "./schema.ts"

const schema: JSONSchemaObject = {
  type: "object",
  properties: {
    store_open: { type: "boolean", default: true },
    notify: { type: "boolean", default: false },
    fee: { type: "integer", default: 500000 },
    ratio: { type: "number", default: 0.5 },
    welcome: { type: "string", default: "hi" },
    provider: {
      type: "string",
      enum: ["manual", "zarinpal"],
      default: "manual",
    },
    sources: { type: "array", items: { enum: ["a", "b"] }, default: ["a"] },
    api_key: { type: "string", format: "secret", default: "sk_live_x" },
    no_default: { type: "string" },
    wrong_type: { type: "integer", default: "10" },
    not_integer: { type: "integer", default: 1.5 },
    bad_enum: { type: "string", enum: ["x"], default: "y" },
    null_default: { type: "string", default: null },
  },
}

test("schemaDefaults keeps well-typed declared defaults", () => {
  assert.deepEqual(schemaDefaults(schema), {
    store_open: true,
    notify: false,
    fee: 500000,
    ratio: 0.5,
    welcome: "hi",
    provider: "manual",
    sources: ["a"],
  })
})

test("schemaDefaults never seeds a secret", () => {
  assert.equal("api_key" in schemaDefaults(schema), false)
})

test("schemaDefaults tolerates a missing schema", () => {
  assert.deepEqual(schemaDefaults(undefined), {})
  assert.deepEqual(schemaDefaults({ type: "object" }), {})
})

test("withDefaults lets stored values win, including false and 0", () => {
  const v = withDefaults(schema, { store_open: false, fee: 0 })
  assert.equal(v.store_open, false)
  assert.equal(v.fee, 0)
  assert.equal(v.welcome, "hi")
})
