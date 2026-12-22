export interface RowOption {
  value: string | number
  label: string
}

// buildOptions turns [value, label] cells of another resource's rows into form
// choices, in the type the field submits. Rows without a usable value are left
// out; a repeated or empty label falls back on showing the value.
export function buildOptions(
  cells: [unknown, unknown][],
  type?: string
): RowOption[] {
  const seen = new Map<string | number, string>()
  for (const [raw, label] of cells) {
    if (typeof raw !== "string" && typeof raw !== "number") continue
    const value =
      type === "integer" || type === "number"
        ? Number(raw)
        : type === "string"
          ? String(raw)
          : raw
    if (value === "" || Number.isNaN(value) || seen.has(value)) continue
    seen.set(value, label == null ? "" : String(label).trim())
  }
  const count = new Map<string, number>()
  for (const l of seen.values()) count.set(l, (count.get(l) ?? 0) + 1)
  return [...seen].map(([value, label]) => ({
    value,
    label: !label
      ? `#${value}`
      : count.get(label)! > 1
        ? `${label} (#${value})`
        : label,
  }))
}

/** Only inline raster images: a bot must not make the browser fetch a URL. */
export function isInlineImage(v: unknown): v is string {
  return (
    typeof v === "string" &&
    /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(v)
  )
}
