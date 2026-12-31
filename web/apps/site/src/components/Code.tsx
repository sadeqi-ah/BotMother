import type { ReactNode } from "react"

import { CopyButton } from "@workspace/ui/components/copy-button"
import { cn } from "@workspace/ui/lib/utils"

import { highlight, type Language, type TokenKind } from "@/lib/highlight"

const colors: Record<TokenKind, string | undefined> = {
  plain: undefined,
  key: "text-link",
  string: "text-success",
  comment: "text-muted-foreground",
}

export function CodeText({
  code,
  language,
}: {
  code: string
  language: Language
}) {
  return highlight(code, language).map(({ kind, text }, index) =>
    kind === "plain" ? (
      text
    ) : (
      <span key={index} className={colors[kind]}>
        {text}
      </span>
    )
  )
}

/** Code to copy. Long lines scroll sideways under the button. */
export function CodeBlock({
  code,
  language,
  label,
  className,
}: {
  code: string
  language: Language
  /** The name of the file, or where to run it. */
  label?: string
  className?: string
}) {
  return (
    <figure className="flex min-w-0 flex-col gap-2">
      {label && (
        <figcaption className="type-caption font-bold text-muted-foreground">
          {label}
        </figcaption>
      )}
      <div
        className={cn(
          "relative min-w-0 overflow-hidden rounded-card bg-card",
          className
        )}
      >
        <pre
          tabIndex={0}
          aria-label={label ?? "Code"}
          className="type-code overflow-x-auto rounded-card py-4.5 ps-5 pe-14 inset-ring-ring outline-hidden focus-visible:inset-ring-2"
        >
          <code>
            <CodeText code={code} language={language} />
          </code>
        </pre>
        <CopyButton
          value={code}
          size="icon-sm"
          variant="ghost"
          aria-label="Copy the code"
          className="absolute end-3 top-3 bg-inherit"
        />
      </div>
    </figure>
  )
}

/** A name from the code inside a sentence. */
export function InlineCode({ children }: { children: ReactNode }) {
  return (
    <code className="font-mono text-[0.88em] font-normal wrap-anywhere text-foreground">
      {children}
    </code>
  )
}
