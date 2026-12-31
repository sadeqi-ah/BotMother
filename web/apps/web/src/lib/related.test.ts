import { test } from "node:test"
import assert from "node:assert/strict"
import { relatedLinks } from "./related.ts"

test("relatedLinks leaves out what the row has no value for", () => {
  const link = (title: string, value_path: string) => ({
    title,
    resource_id: "orders",
    param: "user_id",
    value_path,
  })
  const row = { user: { id: 0 }, empty: "" }
  const links = relatedLinks(
    [link("Orders", "user.id"), link("A", "empty"), link("B", "gone")],
    row
  )
  assert.deepEqual(
    links.map((l) => [l.title, l.filters]),
    [["Orders", { user_id: "0" }]]
  )
  assert.deepEqual(relatedLinks(null, row), [])
})
