import { useState, type ReactNode } from "react"
import { useQuery } from "@tanstack/react-query"

import { Button } from "@workspace/ui/components/button"
import { MediaViewer } from "@workspace/ui/components/media-viewer"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { ToolCallData } from "@workspace/ui/components/tool-call"

import { bots } from "@/lib/api"
import { useBotSchema } from "@/lib/botSchema"
import type { SchemaResource } from "@/lib/schema"
import { OpenChatButton } from "@/components/UserHoverCard"
import { CellRenderer } from "@/components/renderers/CellRenderer"
import { ActionButton } from "@/components/ActionButton"
import { RelatedLinks, type OpenResource } from "@/components/RelatedLinks"
import { ErrorNotice, FormDialog } from "@/components/page"
import { getDottedValue } from "@/lib/renderers"
import { isInlineImage } from "@/lib/rowOptions"

/** A thumbnail that opens over the whole screen: a receipt has to be readable. */
function InlineImage({ src, alt }: { src: string; alt: string }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        aria-label={`Enlarge ${alt}`}
        className="cursor-zoom-in"
        onClick={() => setOpen(true)}
      >
        <img src={src} alt={alt} className="ms-auto max-h-24 rounded-2xl" />
      </button>
      <MediaViewer
        items={[
          {
            id: alt,
            type: "image",
            src,
            alt,
            title: alt,
            downloadName: `${alt}.${/^data:image\/(\w+)/.exec(src)?.[1] ?? "png"}`,
          },
        ]}
        open={open}
        onOpenChange={setOpen}
      />
    </>
  )
}

interface ResourceDetailProps {
  botId: string
  resource: SchemaResource
  /** The row to show, and null when the window is closed. */
  target: { row: unknown; id: unknown } | null
  onClose: () => void
  onChanged?: () => void
  // Set when the resource declares `update` and the user may write.
  onEdit?: (rowId: string, row: unknown) => void
  onOpenResource: OpenResource
}

// ResourceDetail: key/value view of one row (declared columns first, then any
// extra fields the bot returned), with the row's actions in the footer. Without
// a declared detail endpoint it shows the row as the list has it.
export function ResourceDetail({
  botId,
  resource,
  target,
  onClose,
  onChanged,
  onEdit,
  onOpenResource,
}: ResourceDetailProps) {
  const botSchema = useBotSchema()
  // What it said stays readable while the window closes.
  const [shown, setShown] = useState(target)
  if (target && target !== shown) setShown(target)
  const open = target !== null
  const rowId = shown?.id != null ? String(shown.id) : null
  const query = useQuery({
    queryKey: ["resource-detail", botId, resource.id, rowId],
    queryFn: () =>
      rowId ? bots.getResourceDetail(botId, resource.id, rowId) : null,
    enabled: open && !!rowId && !!resource.detail,
  })

  const data = (resource.detail && rowId ? query.data : shown?.row) as
    Record<string, unknown> | null | undefined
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
    <FormDialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={rowId ?? resource.title}
      description={rowId ? resource.title : undefined}
      footer={
        (actions.length > 0 || onEdit) &&
        rowId && (
          <div className="flex w-full flex-wrap justify-end gap-2">
            {onEdit && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => onEdit(rowId, data)}
              >
                {resource.update?.label || "Edit"}
              </Button>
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
        <div className="flex flex-col gap-4" aria-busy>
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="flex justify-between">
              <Skeleton variant="text" className="w-20" />
              <Skeleton variant="text" className="w-28" />
            </div>
          ))}
        </div>
      )}

      {query.isError && (
        <ErrorNotice title="Could not load details" error={query.error} />
      )}

      {data && (
        <RelatedLinks
          related={resource.related}
          row={data}
          onOpen={onOpenResource}
        />
      )}

      {/* The profile resource's row id is the Telegram id (docs/06). */}
      {rowId && botSchema?.schema.user_profile?.resource_id === resource.id && (
        <OpenChatButton id={rowId} />
      )}

      {data && (
        <dl className="flex flex-col gap-3 text-[15px]/5 font-semibold">
          {resource.columns.map((col) => (
            <Row key={col.path} name={col.title}>
              <CellRenderer
                render={col.render}
                value={getDottedValue(data, col.path)}
              />
            </Row>
          ))}
          {extra.map(([key, val]) =>
            typeof val === "object" && val !== null ? (
              <div key={key}>
                <ToolCallData label={key}>
                  {JSON.stringify(val, null, 2)}
                </ToolCallData>
              </div>
            ) : (
              <Row key={key} name={key}>
                {isInlineImage(val) ? (
                  <InlineImage src={val} alt={key} />
                ) : (
                  String(val ?? "—")
                )}
              </Row>
            )
          )}
        </dl>
      )}
    </FormDialog>
  )
}

function Row({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <dt className="shrink-0 font-medium text-muted-foreground">{name}</dt>
      <dd dir="auto" className="min-w-0 text-end wrap-anywhere">
        {children}
      </dd>
    </div>
  )
}
