// Writes one HTML file per page, so the site reads without JavaScript and any
// static host can serve it. Runs after both Vite builds.
import { mkdir, readFile, rm, writeFile } from "node:fs/promises"
import path from "node:path"
import { pathToFileURL } from "node:url"

const root = path.resolve(import.meta.dirname, "..")
const dist = path.join(root, "dist")
const server = path.join(root, "dist-ssr")

const { paths, render } = await import(
  pathToFileURL(path.join(server, "entry-server.js")).href
)
const template = await readFile(path.join(dist, "index.html"), "utf8")

const escape = (text) =>
  text.replace(/[&<>"]/g, (char) => `&#${char.charCodeAt(0)};`)

function fill(page) {
  const title = escape(page.title)
  const description = escape(page.description)
  const head = [
    `<meta name="description" content="${description}" />`,
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="${description}" />`,
    `<meta property="og:type" content="website" />`,
  ].join("\n    ")
  // Functions, since "$&" in the page would mean something in a string.
  const html = template
    .replace(/<title>.*?<\/title>/, () => `<title>${title}</title>`)
    .replace("<!--head-->", () => head)
    .replace(
      '<div id="root"><!--app--></div>',
      () => `<div id="root" data-path="${escape(page.path)}">${page.html}</div>`
    )
  if (!html.includes("data-path=")) throw new Error("index.html has no root")
  return html
}

for (const page of paths) {
  const folder = path.join(dist, page)
  await mkdir(folder, { recursive: true })
  await writeFile(path.join(folder, "index.html"), fill(render(page)))
}
await writeFile(path.join(dist, "404.html"), fill(render("/404")))
await rm(server, { recursive: true })
console.log(`prerendered ${paths.length} pages and 404.html`)
