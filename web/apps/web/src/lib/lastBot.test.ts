import { beforeEach, test } from "node:test"
import assert from "node:assert/strict"

import { lastBot, rememberBot } from "./lastBot.ts"

const store = new Map<string, string>()

beforeEach(() => {
  store.clear()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  }
})

test("round-trips the remembered bot", () => {
  assert.equal(lastBot(), null)
  rememberBot("b1", "Downloader")
  assert.deepEqual(lastBot(), { id: "b1", name: "Downloader" })
})

test("ignores corrupt or wrongly shaped values", () => {
  store.set("botmother.lastBot", "{not json")
  assert.equal(lastBot(), null)
  store.set("botmother.lastBot", JSON.stringify({ id: 7, name: "x" }))
  assert.equal(lastBot(), null)
  store.set("botmother.lastBot", JSON.stringify("b1"))
  assert.equal(lastBot(), null)
})
