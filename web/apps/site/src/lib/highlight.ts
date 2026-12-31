export type Language = "json" | "go" | "python" | "shell" | "env" | "text"
export type TokenKind = "plain" | "key" | "string" | "comment"
export type Token = { kind: TokenKind; text: string }

const GO =
  "break|case|chan|const|continue|default|defer|else|for|func|go|if|import|interface|map|package|range|return|select|struct|switch|type|var"
const PYTHON =
  "and|as|assert|class|def|elif|else|except|for|from|if|import|in|is|lambda|not|or|raise|return|try|while|with|yield"

const quoted = String.raw`"(?:\\.|[^"\\\n])*"`

// One pass per language, so a keyword inside a string is never a keyword. The
// name of the group that matched is the kind of the token.
const patterns: Record<Exclude<Language, "text">, RegExp> = {
  json: new RegExp(`(?<key>${quoted}(?=\\s*:))|(?<string>${quoted})`, "g"),
  go: new RegExp(
    `(?<comment>//.*)|(?<string>${quoted}|\`[^\`]*\`)|(?<key>\\b(?:${GO})\\b)`,
    "g"
  ),
  python: new RegExp(
    `(?<comment>#.*)|(?<string>${quoted})|(?<key>\\b(?:${PYTHON})\\b)`,
    "g"
  ),
  // The command of a line. An indented line continues the one before it.
  shell: /(?<comment>(?<=^|\s)#.*)|(?<key>^[a-z][\w-]*)/gm,
  env: /(?<comment>^#.*)|(?<key>^\w+(?==))|(?<string>(?<==).+)/gm,
}

/** Splits code into colored parts. Together they are always the whole code. */
export function highlight(code: string, language: Language): Token[] {
  if (language === "text") return [{ kind: "plain", text: code }]

  const tokens: Token[] = []
  let end = 0
  for (const match of code.matchAll(patterns[language])) {
    if (match.index > end)
      tokens.push({ kind: "plain", text: code.slice(end, match.index) })
    const kind = Object.entries(match.groups ?? {}).find(
      ([, text]) => text !== undefined
    )?.[0] as TokenKind
    tokens.push({ kind, text: match[0] })
    end = match.index + match[0].length
  }
  if (end < code.length) tokens.push({ kind: "plain", text: code.slice(end) })
  return tokens
}
