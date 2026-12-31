import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import { test } from "node:test"

import { docPages, footerGroups } from "../lib/pages.ts"

const src = new URL("../", import.meta.url)
const files = readdirSync(src, { recursive: true, encoding: "utf8" })
  .filter((name) => name.endsWith(".tsx"))
  .map((name) => ({ name, text: readFileSync(new URL(name, src), "utf8") }))

/** "/docs/shop-bot" is written in docs/ShopBotPage.tsx. */
const fileOf = (path: string) =>
  path
    .replace("/docs/", "-")
    .replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase())
    .replace(/.*/, "docs/$&Page.tsx")

test("the sections of each page are the listed ones, in order", () => {
  for (const page of docPages) {
    const file = files.find(({ name }) => name === fileOf(page.path))
    assert.ok(file, `${page.path} has no file`)
    const ids = [...file.text.matchAll(/<DocsSection\s+id="([^"]+)"/g)]
    assert.deepEqual(
      ids.map((match) => match[1]),
      page.sections.map((section) => section.id)
    )
  }
})

test("every page has a route", () => {
  const app = files.find(({ name }) => name === "App.tsx")!.text
  for (const { path } of docPages)
    assert.ok(app.includes(`path="${path}"`), `${path} has no route`)
})

test("links inside the site lead somewhere", () => {
  const targets = new Set(["/", "/#endpoints"])
  for (const page of docPages) {
    targets.add(page.path)
    for (const { id } of page.sections) targets.add(`${page.path}#${id}`)
  }
  const links = files.flatMap(({ text }) =>
    [...text.matchAll(/\bto="(\/[^"]*)"/g)].map((match) => match[1])
  )
  for (const group of footerGroups) links.push(...group.links.map((l) => l.to))
  assert.ok(links.length > 10)
  for (const link of links) assert.ok(targets.has(link), `${link} is dead`)
})

test("the example document is valid JSON", () => {
  const text = readFileSync(new URL("docs/smallest-schema.json", src), "utf8")
  assert.equal(JSON.parse(text).schema_version, 2)
})
