import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      globals: globals.browser,
    },
    // The components come from CaratUI as they are (npx shadcn add @carat/…).
    // They export class names and hooks beside themselves, and point out
    // exceptions to rules of Next.js, which is not used here.
    rules: { "react-refresh/only-export-components": "off" },
    plugins: {
      "@next/next": {
        rules: { "no-img-element": { create: () => ({}) } },
      },
    },
    linterOptions: { reportUnusedDisableDirectives: "off" },
  },
])
