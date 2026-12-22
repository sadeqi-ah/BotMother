import assert from "node:assert/strict"
import { test } from "node:test"

import { buildOptions, isInlineImage } from "./rowOptions.ts"

test("options take the field's type and stay distinguishable", () => {
  assert.deepEqual(
    buildOptions(
      [
        [1, "DE"],
        ["2", "DE"],
        [3, ""],
        [1, "dup"],
        [null, "x"],
        ["x", "y"],
      ],
      "integer"
    ),
    [
      { value: 1, label: "DE (#1)" },
      { value: 2, label: "DE (#2)" },
      { value: 3, label: "#3" },
    ]
  )
  assert.deepEqual(buildOptions([[7, "A"]], "string"), [
    { value: "7", label: "A" },
  ])
})

test("only inline raster images render", () => {
  assert.ok(isInlineImage("data:image/jpeg;base64,AA=="))
  for (const v of [
    "https://x/y.png",
    "data:image/svg+xml;base64,AA==",
    "data:text/html;base64,AA==",
    null,
  ])
    assert.equal(isInlineImage(v), false)
})
