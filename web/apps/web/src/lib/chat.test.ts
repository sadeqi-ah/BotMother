import assert from "node:assert/strict"
import { test } from "node:test"

import { flatten, kindLabel, mediaView, playTime, previewText } from "./chat.ts"

test("a preview is one line and names the attachment", () => {
  assert.equal(previewText({ kind: "text", text: " hi\n there " }), "hi there")
  assert.equal(previewText({ kind: "photo", text: null }), "Photo")
  assert.equal(previewText({ kind: "video", text: "look" }), "Video: look")
  assert.equal(kindLabel("paid_media"), "Paid media")
})

test("only types the browser shows safely are shown inline", () => {
  assert.equal(mediaView("photo", null), "image")
  assert.equal(mediaView("sticker", "video/webm"), "video")
  assert.equal(mediaView("voice", "audio/ogg; codecs=opus"), "audio")
  assert.equal(mediaView("document", "image/png"), "image")
  assert.equal(mediaView("document", "image/svg+xml"), "file")
  assert.equal(mediaView("photo", "text/html"), "file")
  assert.equal(mediaView("document", null), "file")
})

test("play time", () => {
  assert.equal(playTime(5), "0:05")
  assert.equal(playTime(75), "1:15")
  assert.equal(playTime(3661), "1:01:01")
})

test("overlapping pages keep one copy of a message", () => {
  const page = (...ids: string[]) => ({ items: ids.map((id) => ({ id })) })
  assert.deepEqual(
    flatten([page("5", "4"), page("4", "3")]).map((m) => m.id),
    ["5", "4", "3"]
  )
  assert.deepEqual(flatten(undefined), [])
})
