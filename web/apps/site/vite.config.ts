import path from "path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

export default defineConfig({
  // Both builds read it, so the prerendered links have it too.
  base: process.env.SITE_BASE ?? "/",
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
  // The server build only runs during prerendering, so it bundles everything
  // and never has to resolve a package at run time.
  ssr: { noExternal: true },
})
