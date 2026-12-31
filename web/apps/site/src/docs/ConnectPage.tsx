import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@workspace/ui/components/tabs"

import { CodeBlock, InlineCode as C } from "@/components/Code"
import { DocLink } from "@/docs/DocLink"
import { DocsPage, DocsSection } from "@/docs/DocsPage"
import { DocsTable } from "@/docs/DocsTable"
import { Note } from "@/docs/Note"
import smallestSchema from "@/docs/smallest-schema.json?raw"
import { newBot, pythonSign } from "@/lib/snippets"

export function ConnectPage() {
  return (
    <DocsPage>
      <DocsSection
        id="register"
        intro="In the panel, choose Connect a bot. Enter a name and the base URL, the address where the panel can reach your bot. You get an id and a secret."
      >
        <CodeBlock
          language="env"
          code={`BOTMOTHER_BOT_ID=paste-the-id-here
BOTMOTHER_SECRET=paste-the-secret-here
BOTMOTHER_PANEL_URL=https://panel.example.com`}
        />
        <DocsTable
          head={["Your bot runs", "Addresses"]}
          widths={["w-51.5", ""]}
          rows={[
            [
              "On the panel’s server",
              <>
                Base URL <C>http://127.0.0.1:8000</C>, with the port of your
                bot. Panel URL <C>http://127.0.0.1:8090</C>
              </>,
            ],
            [
              "There, in Docker",
              <>
                The same base URL, with the port published on the server. The
                panel URL is the panel’s domain
              </>,
            ],
            [
              "On another server",
              "Base URL and panel URL are the domains of the two",
            ],
          ]}
        />
        <Note variant="warning" title="The secret is shown once">
          Save it before you leave the page. If it is lost, you have to{" "}
          <DocLink to="/docs/signing#rotate">change it</DocLink>.
        </Note>
      </DocsSection>

      <DocsSection
        id="document"
        intro={
          <>
            This is the smallest useful <C>schema.json</C>: one table with two
            columns and one button. The SDK fills in the bot id and serves it at{" "}
            <C>/schema</C>.
          </>
        }
      >
        <CodeBlock
          language="json"
          label="schema.json"
          code={smallestSchema.trimEnd()}
        />
        <CodeBlock language="go" label="main.go" code={newBot} />
      </DocsSection>

      <DocsSection
        id="rows"
        intro={
          <>
            Each path you declared is a normal route in your bot. Return the
            rows under <C>rows_path</C>, and a <C>next_cursor</C> that is null
            on the last page.
          </>
        }
      >
        <Tabs defaultValue="go" className="gap-2.5">
          <TabsList aria-label="Example">
            <TabsTrigger value="go">Go</TabsTrigger>
            <TabsTrigger value="json">JSON response</TabsTrigger>
          </TabsList>
          <TabsContent value="go">
            <CodeBlock
              language="go"
              code={`bot.HandleFunc("GET /orders",
    func(w http.ResponseWriter, r *http.Request) {
        offset, limit := botsdk.Page(r, 50, 200)
        items, next := botsdk.Slice(orders, offset, limit)
        botsdk.WriteJSON(w, 200, map[string]any{
            "items": items, "next_cursor": next,
        })
    })`}
            />
          </TabsContent>
          <TabsContent value="json">
            <CodeBlock
              language="json"
              code={`{
  "items": [
    { "id": "o1", "status": "paid" },
    { "id": "o2", "status": "pending" }
  ],
  "next_cursor": null
}`}
            />
          </TabsContent>
        </Tabs>
      </DocsSection>

      <DocsSection
        id="actions"
        intro={
          <>
            Buttons, create forms and edit forms are writes. Register them with{" "}
            <C>HandleWriteFunc</C>. A repeated request then gets the first
            answer back and nothing runs twice. See{" "}
            <DocLink to="/docs/actions">Actions and forms</DocLink>.
          </>
        }
      >
        <CodeBlock
          language="go"
          code={`bot.HandleWriteFunc("POST /orders/{id}/refund",
    func(w http.ResponseWriter, r *http.Request) {
        order := refund(r.PathValue("id"))
        botsdk.WriteJSON(w, 200, order)
    })`}
        />
      </DocsSection>

      <DocsSection
        id="events"
        intro="Events fill the timeline and the counters. Take the idempotency key from the source, so a retry is never counted twice. A heartbeat every 30 seconds shows that a node is alive."
      >
        <CodeBlock
          language="go"
          code={`bot.Emit(ctx, botsdk.Event{
    Type:           "order.paid",
    IdempotencyKey: "telegram:update:5521",
    Payload:        botsdk.Payload{Title: "Order o1 paid"},
})

go bot.RunHeartbeats(ctx, func() []botsdk.Node {
    return []botsdk.Node{{NodeID: "main", Role: "worker", Capacity: 4}}
})`}
        />
      </DocsSection>

      <DocsSection
        id="settings"
        intro={
          <>
            Add a <C>settings_schema</C> and the panel shows a settings form.
            The bot pulls the values every 60 seconds. Read them at the start of
            each job. See <DocLink to="/docs/settings">Settings</DocLink>.
          </>
        }
      >
        <CodeBlock
          language="go"
          code={`go bot.RunConfig(ctx)

var s Settings
bot.Config().Decode(&s)`}
        />
      </DocsSection>

      <DocsSection
        id="activate"
        intro="Back in the panel, fetch the schema and run the dry run. It tries every table against your bot. When all of them pass, choose Activate."
      >
        <Note variant="success" title="Ready to activate">
          Schema v1 passed validation and the dry run.
        </Note>
      </DocsSection>

      <DocsSection
        id="without-the-sdk"
        intro={
          <>
            Serve <C>/schema</C> and <C>/health</C> yourself, and check the
            signature on every route except <C>/schema</C>. This function signs
            a request. To check one, sign it again and compare the two in
            constant time.
          </>
        }
      >
        <CodeBlock language="python" label="Python" code={pythonSign} />
        <DocsTable
          code
          head={["Header", "Value"]}
          widths={["w-51.5", ""]}
          rows={[
            ["X-Bot-Id", "Your bot id"],
            [
              "X-Timestamp",
              "Unix seconds. Refuse anything more than 300 seconds off",
            ],
            [
              "X-Signature",
              <>
                The result of <C>sign</C>. The path includes the query, exactly
                as sent
              </>,
            ],
            [
              "X-Idempotency-Key",
              "Sent with every write. Same key, same answer",
            ],
          ]}
        />
        <p className="type-body">
          <DocLink to="/docs/signing">Request signing</DocLink> has the rest:
          how to check a request, known signatures to test with, and what each
          refusal means.
        </p>
      </DocsSection>

      <DocsSection id="problems">
        <DocsTable
          head={["You see", "Check"]}
          widths={["w-66.5", ""]}
          rows={[
            [
              "Unreachable",
              "The panel cannot open the base URL. Try it with curl from the panel’s server, not your laptop. If curl works there but the panel in Docker is refused, upgrade the panel to 0.1.1 or later.",
            ],
            [
              "401, bad signature",
              "The secret, and that you sign the path with its query, unchanged.",
            ],
            [
              "401, timestamp out of window",
              "The clock on either server. They may differ by 5 minutes at most.",
            ],
            [
              "unknown renderer",
              "A warning only. The value is shown as text until you fix the name.",
            ],
          ]}
        />
      </DocsSection>
    </DocsPage>
  )
}
