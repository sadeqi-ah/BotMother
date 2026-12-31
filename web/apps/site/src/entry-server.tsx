import { StrictMode } from "react"
import { renderToString } from "react-dom/server"
import { StaticRouter } from "react-router-dom"

import { App } from "./App.tsx"
import { basename } from "@/lib/base.ts"
import { cleanPath, docPages, getMeta, home } from "@/lib/pages.ts"

export const paths = [home.path, ...docPages.map((page) => page.path)]

export function render(path: string) {
  const html = renderToString(
    <StrictMode>
      <StaticRouter basename={basename} location={basename + path}>
        <App />
      </StaticRouter>
    </StrictMode>
  )
  return { html, path: cleanPath(basename + path), ...getMeta(path) }
}
