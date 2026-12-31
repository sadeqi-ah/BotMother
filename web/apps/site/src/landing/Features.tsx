import { useState, type ReactNode } from "react"
import {
  Alert02Icon,
  ArrowDown01Icon,
  CheckmarkCircle02Icon,
  SentIcon,
  ServerStack01Icon,
  ShoppingCart01Icon,
} from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"

import { BarChart } from "@workspace/ui/components/bar-chart"
import { Button } from "@workspace/ui/components/button"
import { ChatBubble, ChatMessage } from "@workspace/ui/components/chat-bubble"
import { Input } from "@workspace/ui/components/input"
import { Switch } from "@workspace/ui/components/switch"
import { Tabs, TabsList, TabsTrigger } from "@workspace/ui/components/tabs"
import { cn } from "@workspace/ui/lib/utils"

import { Section, SectionHeading } from "@/landing/Section"

export function Features() {
  return (
    <Section className="md:pt-28">
      <SectionHeading title="Declare it once, and the page is there">
        Every part of the panel comes from a key in your document. Leave a key
        out and that page does not appear.
      </SectionHeading>
      <div className="mt-11 grid grid-cols-1 gap-4 md:gap-5 lg:grid-cols-2">
        <Feature
          schemaKey="row_actions"
          title="Buttons that ask for what they need"
          text="Give an action an input schema and the panel draws its form. Mark it confirm and nobody refunds an order by accident."
        >
          <ShipDialog />
        </Feature>
        <Feature
          schemaKey="settings_schema"
          title="Settings without a redeploy"
          text="Operators change values in the panel. Your bot pulls them every 60 seconds and keeps the last copy on disk."
        >
          <SettingsForm />
        </Feature>
        <Feature
          schemaKey="events"
          title="A history you can count"
          text="Send events as they happen. They are stored once each, listed on a timeline and counted on the overview."
        >
          <EventList />
        </Feature>
        <Feature
          schemaKey="chat"
          title="Answer the people who write to your bot"
          text="The panel opens the private conversations your bot keeps. Your bot sends the replies."
        >
          <Chat />
        </Feature>
        <div className="grid grid-cols-1 gap-1.5 rounded-[28px] bg-card p-2.5 lg:col-span-2 lg:grid-cols-[25rem_minmax(0,1fr)] lg:gap-2.5">
          <FeatureText
            schemaKey="charts"
            title="Charts your bot computes"
            text="Your bot returns the points, oldest day first. The panel draws them and sums the period you pick."
          />
          <SalesChart />
        </div>
      </div>
    </Section>
  )
}

function Feature({
  children,
  ...text
}: {
  schemaKey: string
  title: string
  text: string
  children: ReactNode
}) {
  return (
    <div className="rounded-[28px] bg-card p-2.5">
      {/* A picture made of real components, so it follows the theme. */}
      <div
        inert
        aria-hidden
        className="flex min-h-62.5 items-center justify-center rounded-[20px] bg-background px-3.5 py-4 md:h-75 md:px-7"
      >
        {children}
      </div>
      <FeatureText {...text} />
    </div>
  )
}

function FeatureText({
  schemaKey,
  title,
  text,
}: {
  schemaKey: string
  title: string
  text: string
}) {
  return (
    <div className="flex flex-col gap-2 px-4.5 py-5">
      <code className="type-code text-link">{schemaKey}</code>
      <h3 className="type-h4">{title}</h3>
      <p className="type-body">{text}</p>
    </div>
  )
}

function PreviewCard({
  className,
  ...props
}: {
  className?: string
  children: ReactNode
}) {
  return (
    <div
      data-surface="card"
      className={cn(
        "flex w-full max-w-90 flex-col rounded-card bg-card p-4.5",
        className
      )}
      {...props}
    />
  )
}

function PreviewField({
  label,
  value,
  select = false,
}: {
  label: string
  value: string
  select?: boolean
}) {
  return (
    <div className="relative flex flex-col gap-1.5">
      <span className="type-caption font-bold text-muted-foreground">
        {label}
      </span>
      <Input
        readOnly
        value={value}
        className="h-10 px-3.5 text-[15px]/5 font-medium"
      />
      {select && (
        <HugeiconsIcon
          icon={ArrowDown01Icon}
          strokeWidth={2}
          className="absolute end-3.5 bottom-3 size-4"
        />
      )}
    </div>
  )
}

function ShipDialog() {
  return (
    <PreviewCard className="gap-3 py-4">
      <span className="type-label">Ship #1048</span>
      <PreviewField label="Carrier" value="post" select />
      <PreviewField label="Tracking code" value="RR123456785IR" />
      <Button className="w-full">Ship</Button>
    </PreviewCard>
  )
}

function SettingsForm() {
  return (
    <PreviewCard className="gap-3.5">
      <PreviewField label="Max file size (MB)" value="2000" />
      <PreviewField label="Jobs per node" value="4" />
      <div className="type-small flex items-center justify-between font-bold">
        Send receipts
        <Switch checked />
      </div>
    </PreviewCard>
  )
}

const events = [
  {
    icon: CheckmarkCircle02Icon,
    tone: "bg-success-soft text-success",
    title: "Order #1048 paid",
    type: "order.paid",
    time: "2 min. ago",
  },
  {
    icon: ShoppingCart01Icon,
    tone: "bg-info-soft text-info",
    title: "Order #1047 placed",
    type: "order.created",
    time: "9 min. ago",
  },
  {
    icon: Alert02Icon,
    tone: "bg-danger-soft text-danger",
    title: "Payment failed",
    type: "payment.failed",
    time: "14 min. ago",
  },
  {
    icon: ServerStack01Icon,
    tone: "bg-success-soft text-success",
    title: "Node eu-2 online",
    type: "node.online",
    time: "1 hr. ago",
  },
]

function EventList() {
  return (
    <PreviewCard className="max-w-100 gap-4">
      {events.map((event) => (
        <div key={event.title} className="flex items-center gap-3">
          <span
            className={cn(
              "flex size-9 shrink-0 items-center justify-center rounded-full",
              event.tone
            )}
          >
            <HugeiconsIcon
              icon={event.icon}
              strokeWidth={2}
              className="size-4.5"
            />
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="type-small truncate font-bold">{event.title}</span>
            <span className="type-caption text-muted-foreground">
              {event.type}
            </span>
          </span>
          <span className="type-caption shrink-0 text-muted-foreground">
            {event.time}
          </span>
        </div>
      ))}
    </PreviewCard>
  )
}

function Chat() {
  return (
    <div className="flex w-full max-w-100 flex-col">
      <ChatMessage from="them" className="pt-0">
        <ChatBubble>Hi, my order has not arrived yet</ChatBubble>
      </ChatMessage>
      <ChatMessage from="them" joined>
        <ChatBubble>It is #1046</ChatBubble>
      </ChatMessage>
      <ChatMessage from="me">
        <ChatBubble className="max-w-75">
          It left yesterday. Here is the tracking code: RR123456785IR
        </ChatBubble>
      </ChatMessage>
      <ChatMessage from="them">
        <ChatBubble>Thank you!</ChatBubble>
      </ChatMessage>
      <div className="type-small mt-3 flex h-11 items-center justify-between rounded-field bg-field-page px-4 text-muted-foreground">
        Message
        <HugeiconsIcon
          icon={SentIcon}
          strokeWidth={2}
          className="size-5 text-primary"
        />
      </div>
    </div>
  )
}

const sales = [
  59, 82, 75, 68, 61, 54, 67, 88, 61, 98, 112, 83, 77, 106, 118, 93, 130, 110,
  101, 141, 150, 115, 126, 146, 136, 166, 157, 139, 176, 189,
].map((value, index) => ({
  label: `Nov ${index + 1}`,
  value: value * 13_250,
}))

const formatNumber = (value: number) => value.toLocaleString("en-US")

function SalesChart() {
  const [days, setDays] = useState("30")
  const data = sales.slice(-Number(days))
  const total = data.reduce((sum, { value }) => sum + value, 0)

  return (
    <div className="flex min-w-0 flex-col gap-4.5 rounded-[20px] bg-background px-3.5 py-4 md:px-7 md:py-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="type-small font-bold text-muted-foreground">
            Sales
          </div>
          <div className="type-h3 tabular-nums">{formatNumber(total)}</div>
        </div>
        <Tabs value={days} onValueChange={setDays}>
          <TabsList aria-label="Chart period">
            <TabsTrigger value="7">7 days</TabsTrigger>
            <TabsTrigger value="30">30 days</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>
      <BarChart label="Sales" data={data} formatValue={formatNumber} />
    </div>
  )
}
