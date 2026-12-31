import { test } from "node:test"
import assert from "node:assert/strict"
import {
  headerSort,
  parseSort,
  sortOption,
  visibleColumns,
} from "./tablePrefs.ts"

const cols = ["name", "balance"].map((path) => ({
  path,
  title: path,
  render: "text",
}))

test("visibleColumns hides by path but keeps the first column", () => {
  const shown = (hidden: string[]) =>
    visibleColumns(cols, hidden).map((c) => c.path)
  assert.deepEqual(shown(["balance", "gone"]), ["name"])
  assert.deepEqual(shown(["name", "balance"]), ["name"])
  assert.deepEqual(shown([]), ["name", "balance"])
})

test("headerSort only claims options that map to columns", () => {
  const f = (options: string[]) => [{ param: "sort", title: "Sort", options }]
  assert.ok(headerSort(f(["name:asc", "balance:desc"]), cols))
  assert.equal(headerSort(f(["newest"]), cols), undefined)
  assert.equal(headerSort(f(["other:asc"]), cols), undefined)
  assert.equal(headerSort([], cols), undefined)
})

test("sortOption only gives declared options", () => {
  const all = ["name:asc", "name:desc"]
  assert.equal(sortOption(all, null), "")
  assert.equal(sortOption(all, parseSort("name:asc")), "name:asc")
  assert.equal(sortOption(["name:desc"], parseSort("name:asc")), "name:desc")
  assert.equal(sortOption(all, parseSort("other:asc")), "")
})

test("parseSort reads a column path that has a colon or a dot", () => {
  assert.deepEqual(parseSort("a.b:c:desc"), {
    column: "a.b:c",
    direction: "desc",
  })
  assert.equal(parseSort(""), null)
})
