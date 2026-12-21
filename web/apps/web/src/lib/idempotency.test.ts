import { test } from "node:test"
import assert from "node:assert/strict"

import { createKeyMinter } from "./idempotency.ts"

function counter() {
  let n = 0
  return () => `k${++n}`
}

test("same body reuses the key (double click, retry)", () => {
  const m = createKeyMinter(counter())
  assert.equal(m.keyFor({ a: 1 }), "k1")
  assert.equal(m.keyFor({ a: 1 }), "k1")
})

test("a changed body mints a new key", () => {
  const m = createKeyMinter(counter())
  assert.equal(m.keyFor({ a: 1 }), "k1")
  assert.equal(m.keyFor({ a: 2 }), "k2")
  // Going back to an earlier body is a new attempt too.
  assert.equal(m.keyFor({ a: 1 }), "k3")
})

test("reset starts a new attempt for the same body", () => {
  const m = createKeyMinter(counter())
  m.keyFor({ a: 1 })
  m.reset()
  assert.equal(m.keyFor({ a: 1 }), "k2")
})

test("undefined and null bodies share a fingerprint", () => {
  const m = createKeyMinter(counter())
  assert.equal(m.keyFor(undefined), m.keyFor(null))
})

test("default minter yields distinct random keys", () => {
  const a = createKeyMinter().keyFor({})
  const b = createKeyMinter().keyFor({})
  assert.notEqual(a, b)
  assert.ok(a.length >= 32)
})
