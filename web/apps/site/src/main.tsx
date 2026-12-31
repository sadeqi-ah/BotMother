import { StrictMode } from "react"
import { createRoot, hydrateRoot } from "react-dom/client"
import { BrowserRouter } from "react-router-dom"

import "./site.css"
import { App } from "./App.tsx"
import { basename } from "@/lib/base.ts"
import { cleanPath } from "@/lib/pages.ts"

const root = document.getElementById("root")!
const app = (
  <StrictMode>
    <BrowserRouter basename={basename}>
      <App />
    </BrowserRouter>
  </StrictMode>
)

// A host answers unknown paths with 404.html, whose markup is of another page.
if (root.dataset.path === cleanPath(location.pathname)) hydrateRoot(root, app)
else {
  root.replaceChildren()
  createRoot(root).render(app)
}
