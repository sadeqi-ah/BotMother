import { CodeBlock, InlineCode as C } from "@/components/Code"
import { DocLink } from "@/docs/DocLink"
import { DocsPage, DocsSection } from "@/docs/DocsPage"
import { DocsTable } from "@/docs/DocsTable"
import { Note } from "@/docs/Note"

export function EventsPage() {
  return (
    <DocsPage>
      <DocsSection
        id="declare"
        intro="List the types your bot sends. The Events page uses the titles for its filter, and the overview draws a trend for each type."
      >
        <CodeBlock
          language="json"
          code={`"events": [
  { "type": "order.placed", "title": "Order placed" },
  { "type": "order.paid", "title": "Order paid" }
]`}
        />
        <p className="type-body">
          To count a type on the overview, add a{" "}
          <DocLink to="/docs/charts#cards">dashboard card</DocLink>.
        </p>
      </DocsSection>

      <DocsSection
        id="send"
        intro={
          <>
            <C>Emit</C> takes any number of events and splits them into batches.
            It returns what the panel accepted.
          </>
        }
      >
        <CodeBlock
          language="go"
          code={`res, err := bot.Emit(ctx, botsdk.Event{
    Type:           "order.paid",
    IdempotencyKey: "order:o1:paid",
    TelegramUserID: 12345678,
    Payload: botsdk.Payload{
        Title:  "Order o1 paid",
        Fields: map[string]any{"amount": 120000},
    },
})
if err != nil {
    // Keep the events and send them again. Duplicates are not stored.
}
for _, e := range res.Errors {
    log.Printf("event %d: %s", e.Index, e.Code)
}`}
        />
        <Note variant="info" title="Take the key from the source">
          An event with a key the panel already has is counted as a duplicate
          and stored once. A key made from the order or the Telegram update
          stays the same when you retry. A random one does not.
        </Note>
      </DocsSection>

      <DocsSection
        id="payload"
        intro={
          <>
            The payload is any JSON. With a <C>title</C> and a flat{" "}
            <C>fields</C> object, the timeline shows a sentence with small
            labels. Any other shape is shown as JSON.
          </>
        }
      >
        <DocsTable
          code
          head={["Key of an event", "What it holds"]}
          widths={["w-51.5", ""]}
          rows={[
            ["type", "Required"],
            ["idempotency_key", "Required. Different for each event"],
            [
              "occurred_at",
              "Required. The SDK uses the current time if you leave it out. More than 24 hours off is stored, but marked",
            ],
            ["telegram_user_id", "Who it is about"],
            ["correlation_id", "Your own id for events that belong together"],
            ["payload", "Up to 8 KB"],
          ]}
        />
      </DocsSection>

      <DocsSection id="limits">
        <DocsTable
          head={["Limit", "When you go over it"]}
          widths={["w-66.5", ""]}
          rows={[
            [
              "500 events or 1 MB in a request",
              "413, and nothing is stored. Emit splits batches for you",
            ],
            [
              "8 KB in a payload",
              "Only that event is rejected. The rest of the batch is stored",
            ],
            [
              "1,000,000 events a day for each bot",
              <>
                429, and nothing is stored. <C>Emit</C> returns{" "}
                <C>ErrDailyCap</C>. The day starts at midnight UTC
              </>,
            ],
          ]}
        />
        <p className="type-body">
          The panel keeps events for at least 90 days. Older ones are removed a
          month at a time.
        </p>
      </DocsSection>

      <DocsSection
        id="nodes"
        intro="A node is one process or server of your bot. Send a heartbeat for each one every 30 seconds, and the Fleet page shows its load."
      >
        <CodeBlock
          language="go"
          code={`go bot.RunHeartbeats(ctx, func() []botsdk.Node {
    return []botsdk.Node{{
        NodeID: "eu-2", Role: "worker", Region: "de-fra",
        ActiveJobs: pool.Active(), Capacity: 8,
    }}
})`}
        />
        <DocsTable
          head={["Silent for", "What happens"]}
          widths={["w-51.5", ""]}
          rows={[
            ["90 seconds", "The Fleet page marks the node as stale"],
            [
              "5 minutes",
              <>
                The panel sends an <DocLink to="/docs/alerts">alert</DocLink>
              </>,
            ],
          ]}
        />
      </DocsSection>

      <DocsSection
        id="retire"
        intro="When you remove a server for good, say so. The panel then forgets the node and sends no alert. If the node sends a heartbeat later, it is back."
      >
        <CodeBlock language="go" code={`bot.RetireNode(ctx, "eu-2")`} />
        <CodeBlock
          language="json"
          label="Without the SDK, as a heartbeat"
          code={`{ "node_id": "eu-2", "retired": true }`}
        />
      </DocsSection>
    </DocsPage>
  )
}
