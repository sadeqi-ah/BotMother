import { test } from "node:test"
import assert from "node:assert/strict"
import { dailySeries, niceMax } from "./eventSeries.ts"

test("dailySeries fills quiet days and keeps only its type", () => {
  const now = Date.parse("2026-12-23T01:00:00Z")
  const s = dailySeries(
    [
      { type: "a", day: "2026-12-21", count: 4 },
      { type: "b", day: "2026-12-22", count: 9 },
      { type: "a", day: "2026-12-01", count: 7 },
    ],
    "a",
    3,
    now
  )
  assert.deepEqual(s, [
    { day: "2026-12-21", count: 4 },
    { day: "2026-12-22", count: 0 },
    { day: "2026-12-23", count: 0 },
  ])
})

test("niceMax rounds up to a clean number", () => {
  assert.deepEqual(
    [0, 1, 3, 16, 50, 120, 1000].map(niceMax),
    [1, 1, 5, 20, 50, 200, 1000]
  )
})
