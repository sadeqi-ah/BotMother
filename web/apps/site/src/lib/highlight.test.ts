import assert from "node:assert/strict"
import { test } from "node:test"

import { highlight, type Language } from "./highlight.ts"

const kinds = (code: string, language: Language) =>
  highlight(code, language)
    .filter(({ kind }) => kind !== "plain")
    .map(({ kind, text }) => [kind, text])

test("json tells keys from values", () => {
  assert.deepEqual(kinds(`{ "path": "status", "limit": 50 }`, "json"), [
    ["key", `"path"`],
    ["string", `"status"`],
    ["key", `"limit"`],
  ])
})

test("a keyword or comment mark inside a string stays a string", () => {
  assert.deepEqual(kinds(`x := "go // func"`, "go"), [
    ["string", `"go // func"`],
  ])
})

test("shell marks the command, not the lines it continues on", () => {
  assert.deepEqual(kinds("scp a b \\\n    root@SERVER:/x # copy", "shell"), [
    ["key", "scp"],
    ["comment", "# copy"],
  ])
})

test("env splits at the first equals sign", () => {
  assert.deepEqual(kinds("URL=http://a?b=c", "env"), [
    ["key", "URL"],
    ["string", "http://a?b=c"],
  ])
})

test("nothing is lost", () => {
  const code = `def sign(a, b=""):\n    return f"{a}\\n" # end`
  const text = highlight(code, "python")
    .map((token) => token.text)
    .join("")
  assert.equal(text, code)
})
