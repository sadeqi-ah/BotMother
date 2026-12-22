import { test } from "node:test"
import assert from "node:assert/strict"
import { headerSort, nextSort, visibleColumns } from "./tablePrefs.ts"

const cols = ["name", "balance"].map((path) => ({
  path,
  title: path,
  render: "text",
}))

test("visibleColumns hides by path but never blanks the table", () => {
  assert.deepEqual(
    visibleColumns(cols, ["name", "gone"]).map((c) => c.path),
    ["balance"]
  )
  assert.equal(visibleColumns(cols, ["name", "balance"]).length, 2)
})

test("headerSort only claims options that map to columns", () => {
  const f = (options: string[]) => [{ param: "sort", title: "Sort", options }]
  assert.ok(headerSort(f(["name:asc", "balance:desc"]), cols))
  assert.equal(headerSort(f(["newest"]), cols), undefined)
  assert.equal(headerSort(f(["other:asc"]), cols), undefined)
  assert.equal(headerSort([], cols), undefined)
})

test("nextSort cycles desc, asc, off and skips undeclared directions", () => {
  const all = ["name:asc", "name:desc"]
  assert.equal(nextSort(all, "name", ""), "name:desc")
  assert.equal(nextSort(all, "name", "name:desc"), "name:asc")
  assert.equal(nextSort(all, "name", "name:asc"), "")
  assert.equal(nextSort(["name:asc"], "name", ""), "name:asc")
  assert.equal(nextSort(["name:asc"], "name", "name:asc"), "")
})
