import { CodeBlock, InlineCode as C } from "@/components/Code"
import { DocLink } from "@/docs/DocLink"
import { DocsPage, DocsSection } from "@/docs/DocsPage"
import { DocsTable } from "@/docs/DocsTable"

export function EndpointsPage() {
  return (
    <DocsPage>
      <DocsSection
        id="bot"
        intro={
          <>
            Two paths are fixed. All others are the ones you declare. Every
            request here and below is{" "}
            <DocLink to="/docs/signing">signed</DocLink>.
          </>
        }
      >
        <DocsTable
          code
          head={["Request", "Your answer"]}
          widths={["w-51.5", ""]}
          rows={[
            [
              "GET /schema",
              <>
                The <DocLink to="/docs/schema">schema document</DocLink>
              </>,
            ],
            [
              "GET /health",
              <>
                <C>status</C>, <C>version</C>, <C>uptime_s</C>,{" "}
                <C>config_version</C> and maybe <C>problems</C>. See{" "}
                <DocLink to="/docs/alerts#health">
                  how health is decided
                </DocLink>
              </>,
            ],
          ]}
        />
      </DocsSection>

      <DocsSection id="declared">
        <DocsTable
          head={["Part of the document", "Request"]}
          widths={["w-51.5", ""]}
          rows={[
            [
              "A resource",
              <>
                <C>GET path?limit=&cursor=</C> and the filters.{" "}
                <DocLink to="/docs/rows">Rows and paging</DocLink>
              </>,
            ],
            [
              "detail",
              <>
                <C>GET path</C>, with the row’s id
              </>,
            ],
            [
              "create, update",
              <>
                The method you declare, such as <C>POST</C> or <C>PATCH</C>.{" "}
                <DocLink to="/docs/actions#create-edit">
                  Create and edit
                </DocLink>
              </>,
            ],
            [
              "Buttons",
              <>
                <C>POST path</C>.{" "}
                <DocLink to="/docs/actions">Actions and forms</DocLink>
              </>,
            ],
            [
              "charts",
              <>
                <C>GET path?days=30</C>.{" "}
                <DocLink to="/docs/charts">Charts</DocLink>
              </>,
            ],
            [
              "chat",
              <>
                Eight paths under <C>chat.path</C>.{" "}
                <DocLink to="/docs/chat#endpoints">Chat</DocLink>
              </>,
            ],
          ]}
        />
      </DocsSection>

      <DocsSection
        id="panel"
        intro="Three paths on the panel. A bot can send events and heartbeats as soon as it is registered, before you activate it."
      >
        <DocsTable
          code
          head={["Request", "What it is for"]}
          widths={["w-66.5", ""]}
          rows={[
            ["GET /api/v1/bots/{bot_id}/config", "Read the settings"],
            ["POST /api/v1/ingest/events", "Report what happened"],
            ["POST /api/v1/ingest/nodes/heartbeat", "Say that a node is alive"],
          ]}
        />
      </DocsSection>

      <DocsSection
        id="config"
        intro={
          <>
            Send the last <C>ETag</C> in <C>If-None-Match</C>. The answer is 304
            with no body when nothing changed, and this otherwise:
          </>
        }
      >
        <CodeBlock
          language="json"
          code={`{ "config_version": 7, "values": { "store_open": true } }`}
        />
        <p className="type-body">
          Secret fields are left out. See{" "}
          <DocLink to="/docs/settings">Settings</DocLink>.
        </p>
      </DocsSection>

      <DocsSection id="events">
        <CodeBlock
          language="json"
          label="Request"
          code={`{ "events": [ {
  "type": "order.paid",
  "idempotency_key": "order:o1:paid",
  "occurred_at": "2026-12-31T09:20:00Z",
  "telegram_user_id": 12345678,
  "payload": { "title": "Order o1 paid",
               "fields": { "amount": 120000 } }
} ] }`}
        />
        <CodeBlock
          language="json"
          label="Answer"
          code={`{ "accepted": 12, "duplicates": 3, "rejected": 1,
  "errors": [{ "index": 7, "code": "payload_too_large" }] }`}
        />
        <p className="type-body">
          <C>index</C> is the place in your list, from 0. The answer is 200 even
          when some events are rejected.
        </p>
        <DocsTable
          code
          head={["Code", "Why the event was rejected"]}
          widths={["w-51.5", ""]}
          rows={[
            ["malformed", "It is not a valid event, or a time cannot be read"],
            [
              "missing_field",
              "type, idempotency_key or occurred_at is missing",
            ],
            ["payload_too_large", "The payload is over 8 KB"],
            ["event_too_large", "The whole event is over 8.5 KB"],
          ]}
        />
      </DocsSection>

      <DocsSection
        id="heartbeat"
        intro={
          <>
            Send this every 30 seconds for each node. Only <C>node_id</C> is
            required. The answer is <C>{"{}"}</C>.
          </>
        }
      >
        <CodeBlock
          language="json"
          code={`{ "node_id": "eu-2", "role": "worker", "region": "de-fra",
  "active_jobs": 3, "capacity": 8, "version": "1.4.0" }`}
        />
        <p className="type-body">
          <C>{'{ "node_id": "eu-2", "retired": true }'}</C> removes the node
          without an alert.
        </p>
      </DocsSection>

      <DocsSection
        id="errors"
        intro="Errors have the same shape in both directions."
      >
        <CodeBlock
          language="json"
          code={`{ "error": { "code": "replayed",
             "message": "signature already used",
             "retryable": false } }`}
        />
        <DocsTable
          head={["The panel answers", "Why"]}
          widths={["w-66.5", ""]}
          rows={[
            ["401 unauthorized", "The signature, the id or the time is wrong"],
            ["409 replayed", "This signature was already used"],
            [
              "409 bot_not_ingestable",
              "The bot is paused or archived, so events and heartbeats are refused",
            ],
            ["413 too_many_events", "Over 500 events in a request"],
            ["413 batch_too_large", "The request is over 1 MB"],
            ["429 daily_cap_exceeded", "Over 1,000,000 events today"],
            ["503 replay_store_unavailable", "The panel cannot reach Redis"],
          ]}
        />
      </DocsSection>

      <DocsSection id="timeouts" intro="How long the panel waits for your bot.">
        <DocsTable
          head={["Request", "Time"]}
          widths={["w-51.5", ""]}
          rows={[
            ["/health", "5 seconds"],
            ["/schema and reads", "10 seconds"],
            ["Writes", "20 seconds"],
            ["A chat file", "2 minutes"],
          ]}
        />
        <p className="type-body">
          Except for chat files, the panel reads at most 8 MB of an answer.
        </p>
      </DocsSection>
    </DocsPage>
  )
}
