import { useEffect } from "react"

/**
 * Marks <body> as a TON surface while mounted. Dialogs, selects and menus are
 * portaled to <body>, so this is what gives them the TON tokens. Light / dark
 * comes from the `dark` class ThemeProvider puts on <html>.
 */
export function useTonBody() {
  useEffect(() => {
    document.body.classList.add("ton-portal")
    return () => document.body.classList.remove("ton-portal")
  }, [])
}
