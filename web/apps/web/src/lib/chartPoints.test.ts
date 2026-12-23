import { test } from "node:test"
import assert from "node:assert/strict"
import { parsePoints } from "./chartPoints.ts"

test("parsePoints accepts the declared shape", () => {
  assert.deepEqual(parsePoints({ points: [{ x: 7, y: 0 }] }), [
    { x: "7", y: 0 },
  ])
  assert.deepEqual(parsePoints({ points: [] }), [])
})

test("parsePoints refuses anything it would have to guess about", () => {
  for (const bad of [
    null,
    [],
    { points: {} },
    { points: [null] },
    { points: [{ x: "a", y: "5" }] },
    { points: [{ y: 5 }] },
  ])
    assert.equal(parsePoints(bad), null)
})
