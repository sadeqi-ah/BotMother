import {
  Activity01Icon,
  ArrowRight01Icon,
  CheckmarkCircle02Icon,
  DashboardSquare01Icon,
  Message01Icon,
  PackageIcon,
  ShoppingCart01Icon,
} from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"

import { BrandMark, BrandName } from "@/components/Brand"
import { Section, SectionHeading } from "@/landing/Section"

const bots = [
  {
    name: "Shop bot",
    icon: ShoppingCart01Icon,
    address: "shop-bot.example.com",
    count: "2,418",
    unit: "customers",
  },
  {
    name: "Downloader",
    icon: PackageIcon,
    address: "dl.example.com",
    count: "18,902",
    unit: "users",
  },
  {
    name: "Support bot",
    icon: Message01Icon,
    address: "10.0.0.12:8080",
    count: "734",
    unit: "users",
  },
]

const facts = [
  {
    icon: DashboardSquare01Icon,
    title: "The panel asks",
    text: "It calls only the paths your bot declared: reads, actions and forms.",
  },
  {
    icon: Activity01Icon,
    title: "The bot reports",
    text: "It sends events and heartbeats, and pulls its settings.",
  },
  {
    icon: CheckmarkCircle02Icon,
    title: "Both sides sign",
    text: "Every request carries an HMAC-SHA256 signature. Each bot has its own secret.",
  },
]

export function ManyBots() {
  return (
    <Section>
      <SectionHeading title="One panel for all your bots">
        Connect as many as you run. Each one stays on its own server, with its
        own database and token, and you switch between them without signing in
        again.
      </SectionHeading>
      <div className="mt-7 grid grid-cols-1 md:mt-10 lg:grid-cols-[20.625rem_minmax(0,1fr)_29.375rem]">
        <ul className="flex flex-col gap-2 lg:gap-3 lg:pt-14.5">
          {bots.map((bot) => (
            <li
              key={bot.name}
              className="flex h-18 items-center gap-3.5 rounded-card bg-card px-5 lg:h-20"
            >
              <BotIcon icon={bot.icon} />
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="type-label">{bot.name}</span>
                <span className="type-small truncate text-muted-foreground">
                  {bot.address}
                </span>
              </span>
            </li>
          ))}
        </ul>
        <Connections />
        <div className="flex flex-col gap-2 rounded-[28px] bg-card px-2.5 py-3.5 lg:px-3.5">
          <div className="flex h-13 items-center gap-2.5 px-2">
            <BrandMark className="size-9" />
            <span className="flex-1">
              <BrandName className="text-xl/7" />
            </span>
            <span className="type-small text-muted-foreground">
              {bots.length} bots
            </span>
          </div>
          <ul className="flex flex-col gap-2">
            {bots.map((bot) => (
              <li
                key={bot.name}
                className="flex h-18 items-center gap-3.5 rounded-row bg-background px-3.5"
              >
                <BotIcon icon={bot.icon} />
                <span className="type-label flex-1">{bot.name}</span>
                <span className="flex flex-col items-end">
                  <span className="type-label">{bot.count}</span>
                  <span className="type-caption text-muted-foreground">
                    {bot.unit}
                  </span>
                </span>
                <HugeiconsIcon
                  icon={ArrowRight01Icon}
                  strokeWidth={2}
                  aria-hidden
                  className="size-4.5"
                />
              </li>
            ))}
          </ul>
        </div>
      </div>
      <ul className="mt-7 grid gap-5 md:mt-10 lg:grid-cols-3 lg:gap-10">
        {facts.map((fact) => (
          <li key={fact.title} className="flex gap-3">
            <HugeiconsIcon
              icon={fact.icon}
              strokeWidth={2}
              aria-hidden
              className="size-5.5 shrink-0 text-primary"
            />
            <div className="flex flex-col gap-1">
              <h3 className="type-label">{fact.title}</h3>
              <p className="type-small text-pretty text-muted-foreground">
                {fact.text}
              </p>
            </div>
          </li>
        ))}
      </ul>
    </Section>
  )
}

function BotIcon({ icon }: { icon: typeof PackageIcon }) {
  return (
    <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary-soft-foreground">
      <HugeiconsIcon
        icon={icon}
        strokeWidth={2}
        aria-hidden
        className="size-5"
      />
    </span>
  )
}

// Where the middle of each row is, from the top. The rows have fixed heights,
// so the lines meet them at every width.
const lines = [
  { from: 98, to: 110 },
  { from: 190, to: 190 },
  { from: 282, to: 270 },
]

function Connections() {
  const dot = "absolute size-2.5 rounded-full bg-primary"

  return (
    <>
      <div aria-hidden className="relative h-80.5 max-lg:hidden">
        <svg
          viewBox="0 0 100 322"
          preserveAspectRatio="none"
          fill="none"
          className="absolute inset-y-0 start-1.5 h-full w-[calc(100%-0.75rem)] stroke-primary"
        >
          {lines.map(({ from, to }) => (
            <path
              key={from}
              d={`M0 ${from}C50 ${from} 50 ${to} 100 ${to}`}
              strokeWidth={2}
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </svg>
        {lines.map(({ from, to }) => (
          <span key={from}>
            <span className={dot} style={{ top: from - 5, left: 1 }} />
            <span className={dot} style={{ top: to - 5, right: 1 }} />
          </span>
        ))}
      </div>
      <div
        aria-hidden
        className="flex h-12 flex-col items-center py-0.5 lg:hidden"
      >
        <span className="size-2.5 rounded-full bg-primary" />
        <span className="w-0.5 flex-1 bg-primary" />
        <span className="size-2.5 rounded-full bg-primary" />
      </div>
    </>
  )
}
