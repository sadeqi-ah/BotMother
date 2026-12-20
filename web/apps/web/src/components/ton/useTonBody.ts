import { useEffect } from "react"

/**
 * Marks <body> as a TON surface while mounted. Dialogs, selects and menus are
 * portaled to <body>, so this is what gives them the dark TON tokens.
 */
export function useTonBody() {
  useEffect(() => {
    const cls = ["ton-portal", "dark"]
    document.body.classList.add(...cls)
    return () => document.body.classList.remove(...cls)
  }, [])
}
