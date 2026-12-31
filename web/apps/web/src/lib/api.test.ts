import { afterEach, beforeEach, test } from "node:test"
import assert from "node:assert/strict"

import { api, ApiError } from "./api.ts"

interface Call {
  path: string
  init: RequestInit
}

let calls: Call[] = []
let reply: () => Response

beforeEach(() => {
  calls = []
  reply = () => Response.json({ ok: true })
  globalThis.fetch = (async (path: string, init: RequestInit) => {
    calls.push({ path, init })
    return reply()
  }) as typeof fetch
  ;(globalThis as { document?: unknown }).document = {
    cookie: "theme=dark; botmother_csrf=tok%3D1",
  }
})

afterEach(() => {
  delete (globalThis as { document?: unknown }).document
})

const headers = (c: Call) => c.init.headers as Record<string, string>

test("GET sends no CSRF token and no body", async () => {
  await api.get("/admin/me")
  assert.equal(calls[0].init.method, "GET")
  assert.equal(headers(calls[0])["X-CSRF-Token"], undefined)
  assert.equal(calls[0].init.body, undefined)
  assert.equal(calls[0].init.credentials, "same-origin")
})

test("mutations send the decoded CSRF cookie and a JSON body", async () => {
  await api.post("/admin/bots", { name: "x" })
  const h = headers(calls[0])
  assert.equal(h["X-CSRF-Token"], "tok=1")
  assert.equal(h["Content-Type"], "application/json")
  assert.equal(calls[0].init.body, '{"name":"x"}')
})

test("write carries the idempotency key", async () => {
  await api.write("PATCH", "/admin/bots/1/resources/r/9", { a: 1 }, "key-123")
  assert.equal(calls[0].init.method, "PATCH")
  assert.equal(headers(calls[0])["X-Idempotency-Key"], "key-123")
  assert.equal(headers(calls[0])["X-CSRF-Token"], "tok=1")
})

test("error envelope becomes ApiError", async () => {
  reply = () =>
    Response.json(
      {
        error: {
          code: "bot_unreachable",
          message: "timed out",
          retryable: true,
        },
      },
      { status: 502 }
    )
  await assert.rejects(api.get("/x"), (e: unknown) => {
    assert.ok(e instanceof ApiError)
    assert.equal(e.status, 502)
    assert.equal(e.code, "bot_unreachable")
    assert.equal(e.message, "timed out")
    assert.equal(e.retryable, true)
    return true
  })
})

test("non-JSON error keeps defaults", async () => {
  reply = () =>
    new Response("<html>bad gateway</html>", {
      status: 502,
      statusText: "Bad Gateway",
    })
  await assert.rejects(api.get("/x"), (e: unknown) => {
    assert.ok(e instanceof ApiError)
    assert.equal(e.code, "error")
    assert.equal(e.message, "Bad Gateway")
    assert.equal(e.retryable, false)
    return true
  })
})

test("204 resolves to undefined", async () => {
  reply = () => new Response(null, { status: 204 })
  assert.equal(await api.del("/admin/bots/1"), undefined)
})
