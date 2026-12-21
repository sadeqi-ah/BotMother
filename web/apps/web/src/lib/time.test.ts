import { afterEach, beforeEach, mock, test } from "node:test"
import assert from "node:assert/strict"

import { ago, dayLabel, stamp } from "./time.ts"

// Noon local time, so "yesterday" never crosses a DST edge into another day.
const NOW = new Date(2026, 5, 15, 12, 0, 0)

beforeEach(() => mock.timers.enable({ apis: ["Date"], now: NOW }))
afterEach(() => mock.timers.reset())

const minus = (ms: number) => new Date(NOW.getTime() - ms).toISOString()

test("ago buckets seconds, minutes, hours, days", () => {
  assert.equal(ago(undefined), "never")
  assert.equal(ago(minus(12_000)), "12s ago")
  assert.equal(ago(minus(4 * 60_000)), "4m ago")
  assert.equal(ago(minus(3 * 3_600_000)), "3h ago")
  assert.equal(ago(minus(2 * 86_400_000)), "2d ago")
})

test("ago clamps future timestamps to 0s", () => {
  assert.equal(ago(new Date(NOW.getTime() + 60_000).toISOString()), "0s ago")
})

test("dayLabel names today and yesterday, dates otherwise", () => {
  assert.equal(dayLabel(minus(60_000)), "Today")
  assert.equal(dayLabel(minus(24 * 3_600_000)), "Yesterday")
  const older = dayLabel(minus(5 * 86_400_000))
  assert.notEqual(older, "Today")
  assert.notEqual(older, "Yesterday")
})

test("stamp prefixes the day label to the clock", () => {
  assert.match(stamp(minus(60_000)), /^Today \d{2}:\d{2}$/)
  assert.match(stamp(minus(24 * 3_600_000)), /^Yesterday \d{2}:\d{2}$/)
})
