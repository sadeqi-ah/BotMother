import { Link } from "react-router-dom"

import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"

import { Section, SectionHeading } from "@/landing/Section"

type Endpoint = { method: "GET" | "POST"; path: string; text: string }

const answers: Endpoint[] = [
  { method: "GET", path: "/schema", text: "The document" },
  { method: "GET", path: "/health", text: "Status, version, uptime" },
]

const calls: Endpoint[] = [
  {
    method: "GET",
    path: "/api/v1/bots/{bot_id}/config",
    text: "Current settings",
  },
  { method: "POST", path: "/api/v1/ingest/events", text: "Up to 500 events" },
  {
    method: "POST",
    path: "/api/v1/ingest/nodes/heartbeat",
    text: "Every 30 seconds",
  },
]

export function AnyLanguage() {
  return (
    <Section id="endpoints">
      <SectionHeading
        title="Go has an SDK. Everything else has HTTP."
        className="max-w-215"
      >
        The SDK signs requests, checks signatures, batches events and caches
        settings for you. In another language, you write five fixed endpoints,
        the paths you declare, and one signature.
      </SectionHeading>
      <div className="mt-10 grid grid-cols-1 gap-4 md:gap-5 lg:grid-cols-2">
        <Endpoints title="Your bot answers" endpoints={answers} />
        <Endpoints title="Your bot calls" endpoints={calls} />
      </div>
      <div className="mt-10 flex flex-wrap gap-2.5 md:gap-3">
        <Button asChild variant="secondary">
          <Link to="/docs/go-sdk">Read about the Go SDK</Link>
        </Button>
        <Button asChild variant="secondary">
          <Link to="/docs/signing">Request signing</Link>
        </Button>
      </div>
    </Section>
  )
}

function Endpoints({
  title,
  endpoints,
}: {
  title: string
  endpoints: Endpoint[]
}) {
  return (
    <div className="rounded-[28px] bg-card px-4.5 py-6 md:px-7">
      <h3 className="type-h4">{title}</h3>
      <ul className="mt-1">
        {endpoints.map(({ method, path, text }) => (
          <li
            key={path}
            className="flex gap-1 py-3 max-md:flex-col md:items-center md:gap-3.5"
          >
            <span className="w-14 shrink-0">
              <Badge variant={method === "GET" ? "info" : "success"}>
                {method}
              </Badge>
            </span>
            <code className="type-code min-w-0 flex-1 wrap-anywhere">
              {path}
            </code>
            <span className="type-small shrink-0 text-muted-foreground md:w-42">
              {text}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}
