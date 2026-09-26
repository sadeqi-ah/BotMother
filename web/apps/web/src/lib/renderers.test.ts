import { test } from "node:test"
import assert from "node:assert/strict"

import {
  getDottedValue,
  formatBytes,
  formatDuration,
  formatDatetime,
  formatRelativeTime,
  formatMoney,
  formatPercent,
  djb2,
  djb2BadgeVariant,
} from "./renderers.ts"

test("getDottedValue resolves nested and shallow keys", () => {
  const row = {
    id: "job_123",
    user: {
      tg_id: 998877,
      profile: { name: "Alice" },
    },
    items: ["first", "second"],
  }

  assert.equal(getDottedValue(row, "id"), "job_123")
  assert.equal(getDottedValue(row, "user.tg_id"), 998877)
  assert.equal(getDottedValue(row, "user.profile.name"), "Alice")
  assert.equal(getDottedValue(row, "nonexistent"), undefined)
  assert.equal(getDottedValue(row, "user.missing.deep"), undefined)
  assert.equal(getDottedValue(null, "id"), undefined)
  assert.equal(getDottedValue(undefined, "id"), undefined)
})

test("formatBytes formats correctly across 1024 units", () => {
  assert.equal(formatBytes(0), "0 B")
  assert.equal(formatBytes(1024), "1.0 KiB")
  assert.equal(formatBytes(1024 * 1024 * 1.5), "1.5 MiB")
  assert.equal(formatBytes(1024 * 1024 * 1024 * 5), "5.0 GiB")
  assert.equal(formatBytes(-2048), "-2.0 KiB")
  assert.equal(formatBytes("invalid"), "invalid")
})

test("formatDuration formats milliseconds to human duration", () => {
  assert.equal(formatDuration(500), "500ms")
  assert.equal(formatDuration(1200), "1.2s")
  assert.equal(formatDuration(65000), "1m 05s")
  assert.equal(formatDuration(3660000), "1h 01m")
  assert.equal(formatDuration(-10), "-10")
})

test("formatMoney adds thousands separators", () => {
  assert.equal(formatMoney(250000), "250,000")
  assert.equal(formatMoney(0), "0")
  assert.equal(formatMoney(123456789), "123,456,789")
  assert.equal(formatMoney("xyz"), "xyz")
})

test("formatPercent handles ratios and percentages", () => {
  // 0..1 ratio
  assert.deepEqual(formatPercent(0.45), { display: "45%", pct: 45 })
  assert.deepEqual(formatPercent(1), { display: "100%", pct: 100 })
  // 0..100 raw percentage
  assert.deepEqual(formatPercent(75), { display: "75%", pct: 75 })
  assert.deepEqual(formatPercent(0), { display: "0%", pct: 0 })
  // Clamping visual bar
  assert.deepEqual(formatPercent(150), { display: "150%", pct: 100 })
  assert.deepEqual(formatPercent(-10), { display: "-10%", pct: 0 })
})

test("formatDatetime handles dates and invalid fallback", () => {
  const dt = formatDatetime("2026-09-25T15:00:00Z")
  assert.ok(dt.length > 5, "should format ISO string")
  assert.equal(formatDatetime("not-a-date"), "not-a-date")
  assert.equal(formatDatetime(null), "—")
})

test("formatRelativeTime formats durations relative to base date", () => {
  const base = new Date("2026-09-25T15:00:00Z")
  const justNow = new Date("2026-09-25T15:00:02Z")
  assert.equal(formatRelativeTime(justNow, base), "just now")

  const pastMin = new Date("2026-09-25T14:55:00Z")
  assert.equal(formatRelativeTime(pastMin, base), "5 minutes ago")

  const pastHour = new Date("2026-09-25T13:00:00Z")
  assert.equal(formatRelativeTime(pastHour, base), "2 hours ago")
})

test("djb2 produces deterministic hashes and variants", () => {
  const h1 = djb2("youtube")
  const h2 = djb2("youtube")
  assert.equal(h1, h2)

  const v1 = djb2BadgeVariant("youtube")
  const v2 = djb2BadgeVariant("youtube")
  assert.equal(v1, v2)
  assert.ok(["default", "secondary", "outline"].includes(v1))
})
