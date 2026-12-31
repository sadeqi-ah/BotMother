import { useState, type ReactNode } from "react"
import {
  Activity01Icon,
  ArrowDown01Icon,
  DashboardSquare01Icon,
  Message01Icon,
  PackageIcon,
  Search01Icon,
  Settings01Icon,
  ShoppingCart01Icon,
} from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"

import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import { CopyButton } from "@workspace/ui/components/copy-button"
import { cn } from "@workspace/ui/lib/utils"

import { CodeText } from "@/components/Code"

/** A key of the document, and the column of the table that it draws. */
type Part = "status" | "total" | "placed" | "ship"

const parts: { code: string; part?: Part }[] = [
  {
    code: `{
  "id": "orders",
  "request": { "path": "/shop/orders" },
  "columns": [`,
  },
  {
    part: "status",
    code: `    { "path": "status",
      "render": "badge" },`,
  },
  {
    part: "total",
    code: `    { "path": "total_rial",
      "render": "money" },`,
  },
  {
    part: "placed",
    code: `    { "path": "placed_at",
      "render": "relative_time" }`,
  },
  {
    code: `  ],
  "row_actions": [`,
  },
  {
    part: "ship",
    code: `    { "title": "Ship",
      "path": "/shop/orders/{id}/ship" }`,
  },
  {
    code: `  ]
}`,
  },
]

const documentText = parts.map(({ code }) => code).join("\n")

const statuses = {
  paid: "info",
  pending: "warning",
  shipped: "default",
  delivered: "success",
  cancelled: "destructive",
} as const

const orders: {
  id: string
  status: keyof typeof statuses
  total: string
  placed: string
}[] = [
  { id: "#1048", status: "paid", total: "1,250,000", placed: "2 min. ago" },
  { id: "#1047", status: "pending", total: "480,000", placed: "9 min. ago" },
  { id: "#1046", status: "shipped", total: "2,130,000", placed: "1 hr. ago" },
  { id: "#1045", status: "delivered", total: "760,000", placed: "3 hr. ago" },
  { id: "#1044", status: "paid", total: "315,000", placed: "5 hr. ago" },
  { id: "#1043", status: "cancelled", total: "940,000", placed: "yesterday" },
  { id: "#1042", status: "delivered", total: "1,680,000", placed: "yesterday" },
]

const menu = [
  { icon: DashboardSquare01Icon, label: "Overview" },
  { icon: Message01Icon, label: "Chat", count: 3 },
  { icon: ShoppingCart01Icon, label: "Orders", active: true },
  { icon: PackageIcon, label: "Catalog" },
  { icon: Activity01Icon, label: "Events" },
  { icon: Settings01Icon, label: "Settings" },
]

/**
 * The document beside the page it becomes. Pointing at a part of one side marks
 * the same part of the other.
 */
export function DocumentStage() {
  const [part, setPart] = useState<Part>("status")

  return (
    <div className="mx-auto w-full max-w-7xl px-2 pb-7 md:px-6 md:pb-12">
      <div className="grid gap-2 rounded-[28px] bg-card p-2 md:gap-2.5 md:p-2.5 lg:grid-cols-[25.5rem_minmax(0,1fr)]">
        <div className="min-w-0 py-5 md:px-3.5">
          <div className="flex h-10 items-center justify-between px-2.5 pb-2">
            <p className="type-small font-bold">Your bot answers GET /schema</p>
            <CopyButton
              value={documentText}
              size="icon-sm"
              variant="ghost"
              aria-label="Copy the document"
            />
          </div>
          <pre
            tabIndex={0}
            aria-label="Schema document"
            className="type-code overflow-x-auto rounded-xl outline-ring focus-visible:outline-2"
          >
            <code className="block w-max min-w-full">
              {parts.map(({ code, part: own }, index) => (
                <span
                  key={index}
                  onPointerEnter={own && (() => setPart(own))}
                  className={cn(
                    "block rounded-xl px-2.5 transition-colors duration-200",
                    own && "py-1",
                    own === part && "bg-primary-soft"
                  )}
                >
                  <CodeText code={code} language="json" />
                  {/* Keeps the lines apart when the text is selected. */}
                  {"\n"}
                </span>
              ))}
            </code>
          </pre>
        </div>
        <div
          role="img"
          aria-label="The orders page that the panel draws from this document: a table with a status badge, the total, the time and a Ship button on each row."
          className="flex min-w-0 gap-4 rounded-[20px] bg-background px-2 py-3.5 md:p-4"
        >
          <SideCards />
          <OrdersPage part={part} onPart={setPart} />
        </div>
      </div>
    </div>
  )
}

function SideCards() {
  return (
    <div className="flex w-47.5 shrink-0 flex-col gap-3 max-xl:hidden">
      <div className="rounded-card bg-primary p-3.5 text-primary-foreground">
        <div className="type-caption flex items-center justify-between font-bold">
          <span className="rounded-full bg-primary-foreground px-2.25 py-0.75 text-[#085e9c]">
            Active
          </span>
          Schema v3
        </div>
        <div className="mt-0.5 text-[40px]/[46px] font-extrabold tracking-[-0.01em]">
          2,418
        </div>
        <div className="type-small font-bold">Customers</div>
        <div className="type-small mt-3 flex h-10.5 items-center gap-2 rounded-row bg-white/20 px-1.5 font-bold">
          <span className="flex size-7.5 items-center justify-center rounded-full bg-primary-foreground text-primary">
            <Icon icon={ShoppingCart01Icon} className="size-4.25" />
          </span>
          <span className="flex-1">Shop bot</span>
          <Icon icon={ArrowDown01Icon} className="size-4.5" />
        </div>
      </div>
      <div className="flex flex-col gap-0.5 rounded-card bg-card p-2">
        {menu.map(({ icon, label, count, active }) => (
          <div
            key={label}
            className={cn(
              "type-small flex h-11 items-center gap-2.5 rounded-row px-3 font-bold",
              active && "bg-primary-tint text-primary-tint-foreground"
            )}
          >
            <Icon icon={icon} className="size-5" />
            <span className="flex-1">{label}</span>
            {count && (
              <span className="type-caption text-muted-foreground">
                {count}
              </span>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

function OrdersPage({
  part,
  onPart,
}: {
  part: Part
  onPart: (part: Part) => void
}) {
  // The cells of one column, joined into one strip.
  const cell = (own?: Part, className?: string) => ({
    onPointerEnter: own && (() => onPart(own)),
    className: cn(
      "px-2 transition-colors duration-200 sm:px-3",
      own === part && "bg-primary-soft",
      className
    ),
  })
  const head = "h-10 rounded-t-[14px] text-start font-bold"
  const last = (index: number) =>
    index === orders.length - 1 ? "rounded-b-[14px]" : undefined

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-3.5">
      <div className="flex items-center justify-between px-1.5">
        <span className="type-h3">Orders</span>
        <FakeButton>Refresh</FakeButton>
      </div>
      <div className="type-small flex gap-2">
        <div className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-field bg-field-page px-3.5 text-muted-foreground">
          <Icon icon={Search01Icon} className="size-4" />
          <span className="truncate">Search orders or customers</span>
        </div>
        <div className="flex h-9 items-center gap-1.5 rounded-field bg-field-page px-3.5 font-bold">
          Status
          <Icon icon={ArrowDown01Icon} className="size-4" />
        </div>
      </div>
      <div className="flex-1 rounded-card bg-card px-1 py-2.5 sm:px-2.5">
        <table className="type-small w-full border-separate border-spacing-0 whitespace-nowrap">
          <thead className="type-caption text-muted-foreground">
            <tr>
              <th {...cell(undefined, head)}>Order</th>
              <th {...cell("status", head)}>Status</th>
              <th {...cell("total", cn(head, "text-end max-[359px]:hidden"))}>
                Total
              </th>
              <th {...cell("placed", cn(head, "max-sm:hidden"))}>Placed</th>
              <th {...cell("ship", head)} />
            </tr>
          </thead>
          <tbody>
            {orders.map((order, index) => (
              <tr key={order.id} className="h-12.5">
                <td {...cell(undefined, "font-bold")}>{order.id}</td>
                <td {...cell("status", last(index))}>
                  <Badge variant={statuses[order.status]}>{order.status}</Badge>
                </td>
                <td
                  {...cell(
                    "total",
                    cn("text-end font-bold max-[359px]:hidden", last(index))
                  )}
                >
                  {order.total}
                </td>
                <td
                  {...cell(
                    "placed",
                    cn("text-muted-foreground max-sm:hidden", last(index))
                  )}
                >
                  {order.placed}
                </td>
                <td {...cell("ship", cn("text-center", last(index)))}>
                  <FakeButton>Ship</FakeButton>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

/** Looks like a button of the panel, but cannot be reached or pressed. */
function FakeButton({ children }: { children: ReactNode }) {
  return (
    <Button
      asChild
      size="sm"
      variant="secondary"
      className="pointer-events-none"
    >
      <span>{children}</span>
    </Button>
  )
}

function Icon({
  icon,
  className,
}: {
  icon: typeof Search01Icon
  className: string
}) {
  return (
    <HugeiconsIcon
      icon={icon}
      strokeWidth={2}
      aria-hidden
      className={cn("shrink-0", className)}
    />
  )
}
