import { test } from "node:test"
import assert from "node:assert/strict"
import { csvCell, toCsv } from "./csv.ts"

test("csvCell quotes separators and leaves plain values alone", () => {
  assert.equal(csvCell(null), "")
  assert.equal(csvCell(false), "false")
  assert.equal(csvCell("سلام"), "سلام")
  assert.equal(csvCell('a "b", c\nd'), '"a ""b"", c\nd"')
  assert.equal(csvCell({ a: 1 }), '"{""a"":1}"')
})

test("csvCell disarms formulas but keeps signed numbers", () => {
  assert.equal(csvCell("=1+1"), "'=1+1")
  assert.equal(csvCell("@cmd"), "'@cmd")
  assert.equal(csvCell("-2+3"), "'-2+3")
  assert.equal(csvCell("\t=1"), "'\t=1")
  assert.equal(csvCell('=A(",")'), '"\'=A("","")"')
  assert.equal(csvCell(-500), "-500")
  assert.equal(csvCell("+98912"), "+98912")
})

test("toCsv follows dotted paths in column order", () => {
  const cols = [
    { path: "u.name", title: "Name", render: "text" },
    { path: "n", title: "N", render: "money" },
  ]
  assert.equal(
    toCsv(cols, [{ n: 5, u: { name: "Ali" } }, {}]),
    "Name,N\r\nAli,5\r\n,"
  )
})
