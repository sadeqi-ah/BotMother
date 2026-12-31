import path from "path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    rolldownOptions: {
      // The bundler puts a helper that the icon chunks need into a chunk that
      // imports them. Without this, an icon can run before the helper exists,
      // and the built panel is a blank page ("e is not a function"). The dev
      // server does not show it.
      output: { strictExecutionOrder: true },
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
})
