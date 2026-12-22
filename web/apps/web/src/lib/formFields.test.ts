import { test } from "node:test"
import assert from "node:assert/strict"
import { isoToLocalInput, localInputToIso, parseList } from "./formFields.ts"

test("parseList reads integers and reports what it cannot read", () => {
  assert.deepEqual(parseList("1, 2 3\n4,", "integer"), {
    items: [1, 2, 3, 4],
    invalid: [],
  })
  assert.deepEqual(parseList("1, x, 2.5", "integer"), {
    items: [1],
    invalid: ["x", "2.5"],
  })
  assert.deepEqual(parseList("a b, c", "string").items, ["a b", "c"])
  assert.deepEqual(parseList("  ", "integer").items, [])
})

test("date-time fields round-trip through local time", () => {
  const iso = "2026-12-23T10:30:00.000Z"
  assert.equal(localInputToIso(isoToLocalInput(iso)), iso)
  assert.equal(
    localInputToIso(isoToLocalInput("2026-12-23T14:00:00+03:30")),
    iso
  )
  assert.equal(isoToLocalInput("nope"), "")
  assert.equal(localInputToIso(""), undefined)
})
