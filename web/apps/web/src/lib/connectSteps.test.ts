import assert from "node:assert/strict"
import { test } from "node:test"

import { openStep } from "./connectSteps.ts"

const invalid = { valid: false, dry_run_ok: false }
const valid = { valid: true, dry_run_ok: false }
const tested = { valid: true, dry_run_ok: true }

test("a reload stays on the step", () => {
  assert.equal(openStep("register", null), "register")
  assert.equal(openStep("connect", null), "connect")
  assert.equal(openStep("import", null), "import")
  assert.equal(openStep("dry-run", valid), "dry-run")
  assert.equal(openStep("activate", tested), "activate")
})

test("earlier steps stay open", () => {
  assert.equal(openStep("register", tested), "register")
  assert.equal(openStep("import", tested), "import")
})

test("a step whose conditions are not met falls back", () => {
  assert.equal(openStep("dry-run", null), "import")
  assert.equal(openStep("activate", invalid), "import")
  assert.equal(openStep("activate", valid), "dry-run")
})

test("without a step it continues where the person stopped", () => {
  assert.equal(openStep(undefined, null), "connect")
  assert.equal(openStep("nonsense", invalid), "import")
  assert.equal(openStep(undefined, valid), "dry-run")
  assert.equal(openStep(undefined, tested), "activate")
})
