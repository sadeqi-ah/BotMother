import { useState } from "react"
import { useQuery } from "@tanstack/react-query"

import { bots } from "@/lib/api"
import { useBotSchema } from "@/lib/botSchema"
import type { SchemaResource } from "@/lib/schema"
import { OpenChatButton } from "@/components/UserHoverCard"
import { CellRenderer } from "@/components/renderers/CellRenderer"
import { ActionButton } from "@/components/ActionButton"
import { RelatedLinks, type OpenResource } from "@/components/RelatedLinks"
import { ErrorCard, TonButton, TonDialog } from "@/components/ton/ui"
import { getDottedValue } from "@/lib/renderers"
import { isInlineImage } from "@/lib/rowOptions"

/** A thumbnail that opens to full width: a receipt has to be readable. */
function InlineImage({ src, alt }: { src: string; alt: string }) {
  const [large, setLarge] = useState(false)
  return (
    <button
      type="button"
      aria-expanded={large}
      aria-label={large ? `Shrink ${alt}` : `Enlarge ${alt}`}
      className={large ? "block w-full cursor-zoom-out" : "cursor-zoom-in"}
      onClick={() => setLarge(!large)}
    >
      <img
        src={src}
        alt={alt}
        className={large ? "w-full rounded-xl" : "ml-auto max-h-24 rounded-xl"}
      />
    </button>
  )
}

interface ResourceDetailProps {
  botId: string
  resource: SchemaResource
  rowId: string | null
  open: boolean
  onClose: () => void
  onChanged?: () => void
  // Set when the resource declares `update` and the user may write.
  onEdit?: (rowId: string, row: unknown) => void
  onOpenResource: OpenResource
}

// ResourceDetail: key/value view of one row (declared columns first, then any
// extra fields the bot returned), with the row's actions in the footer.
export function ResourceDetail({
  botId,
  resource,
  rowId,
  open,
  onClose,
  onChanged,
  onEdit,
  onOpenResource,
}: ResourceDetailProps) {
  const botSchema = useBotSchema()
  const query = useQuery({
    queryKey: ["resource-detail", botId, resource.id, rowId],
    queryFn: () =>
      rowId ? bots.getResourceDetail(botId, resource.id, rowId) : null,
    enabled: open && !!rowId && !!resource.detail,
  })

  const data = query.data as Record<string, unknown> | null | undefined
  const declared = new Set(resource.columns.map((c) => c.path.split(".")[0]))
  // The row's own edit form is for the dialog, not for reading.
  if (resource.update?.input_schema_path)
    declared.add(resource.update.input_schema_path.split(".")[0])
  const extra =
    data && typeof data === "object"
      ? Object.entries(data).filter(([k]) => !declared.has(k))
      : []
  const actions = resource.row_actions ?? []

  return (
    <TonDialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      closable
      title={rowId ?? ""}
      description={resource.title}
      footer={
        (actions.length > 0 || onEdit) &&
        rowId && (
          <div className="grid w-full auto-cols-fr grid-flow-col gap-2.5">
            {onEdit && (
              <TonButton tone="secondary" onClick={() => onEdit(rowId, data)}>
                {resource.update?.label || "Edit"}
              </TonButton>
            )}
            {actions.map((a) => (
              <ActionButton
                key={a.id}
                botId={botId}
                action={a}
                resourceId={resource.id}
                rowId={rowId}
                onDone={() => {
                  query.refetch()
                  onChanged?.()
                }}
              />
            ))}
          </div>
        )
      }
    >
      {query.isLoading && (
        <div className="ton-kv">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i}>
              <span className="h-3 w-20 animate-pulse rounded bg-[var(--ton-divider)]" />
              <span className="h-3 w-28 animate-pulse rounded bg-[var(--ton-divider)]" />
            </div>
          ))}
        </div>
      )}

      {query.isError && (
        <ErrorCard title="Could not load details" error={query.error} />
      )}

      {data && (
        <RelatedLinks
          related={resource.related}
          row={data}
          onOpen={onOpenResource}
          className="mb-3"
        />
      )}

      {/* The profile resource's row id is the Telegram id (docs/06). */}
      {rowId && botSchema?.schema.user_profile?.resource_id === resource.id && (
        <OpenChatButton id={rowId} />
      )}

      {data && (
        <dl className="ton-kv">
          {resource.columns.map((col) => (
            <div key={col.path}>
              <dt>{col.title}</dt>
              <dd>
                <CellRenderer
                  render={col.render}
                  value={getDottedValue(data, col.path)}
                />
              </dd>
            </div>
          ))}
          {extra.map(([key, val]) => (
            <div key={key}>
              <dt>{key}</dt>
              <dd className="min-w-0">
                {isInlineImage(val) ? (
                  <InlineImage src={val} alt={key} />
                ) : typeof val === "object" && val !== null ? (
                  <pre className="ton-code max-w-[240px] text-left">
                    {JSON.stringify(val, null, 2)}
                  </pre>
                ) : (
                  <span className="ton-mono break-all">
                    {String(val ?? "—")}
                  </span>
                )}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </TonDialog>
  )
}
