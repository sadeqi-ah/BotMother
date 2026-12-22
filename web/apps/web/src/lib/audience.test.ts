import assert from "node:assert/strict"
import { test } from "node:test"

import {
  audienceReady,
  completeConditions,
  parseConditions,
} from "./audience.ts"
import type { AudienceField } from "./schema.ts"

const fields: AudienceField[] = [
  { field: "balance", title: "Balance", type: "number" },
  { field: "lang", title: "Language", type: "enum", options: ["fa", "en"] },
]
const ok = { field: "balance", op: "gte" as const, value: 0 }

test("complete conditions keep every rule, including a zero", () => {
  const c = {
    match: "any" as const,
    rules: [ok, { field: "lang", op: "neq" as const, value: "fa" }],
  }
  assert.deepEqual(completeConditions(c, fields), c)
})

test("one unfinished or unknown rule blocks the whole audience", () => {
  for (const bad of [
    { field: "balance", op: "gte" },
    { field: "balance", op: "gte", value: "" },
    { field: "balance", op: "gte", value: "5" },
    { field: "gone", op: "eq", value: 1 },
    { field: "lang", op: "gte", value: "fa" },
  ])
    assert.equal(
      completeConditions({ match: "all", rules: [ok, bad] }, fields),
      null
    )
})

test("empty, oversized or malformed conditions never pass", () => {
  for (const bad of [
    undefined,
    null,
    "x",
    {},
    { match: "all", rules: [] },
    { match: "x", rules: [ok] },
    { match: "all", rules: Array(21).fill(ok) },
  ])
    assert.equal(completeConditions(bad, fields), null)
  assert.equal(parseConditions("nope"), undefined)
  assert.equal(parseConditions('{"a":1}'), undefined)
})

test("a form is ready when its audience is absent or finished", () => {
  const schema = {
    properties: { to: { type: "object" as const, format: "audience" } },
  }
  assert.equal(audienceReady(schema, {}, fields), true)
  assert.equal(
    audienceReady(schema, { to: { match: "all", rules: [ok] } }, fields),
    true
  )
  assert.equal(
    audienceReady(
      schema,
      { to: { match: "all", rules: [{ field: "balance", op: "gte" }] } },
      fields
    ),
    false
  )
})
