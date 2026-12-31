import { CheckmarkCircle02Icon, Copy01Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"

import { Badge } from "@workspace/ui/components/badge"
import { Progress } from "@workspace/ui/components/progress"

import { CodeBlock, InlineCode as C } from "@/components/Code"
import { DocLink } from "@/docs/DocLink"
import { DocsPage, DocsSection } from "@/docs/DocsPage"
import { DocsTable } from "@/docs/DocsTable"
import { Note } from "@/docs/Note"

const keyHead = ["Key", "What it holds"]
const keyWidths = ["w-51.5", ""]

export function SchemaPage() {
  return (
    <DocsPage>
      <DocsSection id="top-level">
        <DocsTable
          code
          head={keyHead}
          widths={keyWidths}
          rows={[
            [
              "schema_version",
              <>
                Always <C>2</C>
              </>,
            ],
            [
              "name",
              <>
                Shown in the panel. <C>version</C> is your own build version
              </>,
            ],
            ["base_url", "Comes before every path you declare"],
            [
              "update_delivery",
              <>
                <C>direct</C>. The bot gets its own Telegram updates
              </>,
            ],
            [
              "config_delivery",
              <>
                <C>pull</C>. The bot asks for its settings
              </>,
            ],
            ["resources", "The tables. One page for each"],
            ["global_actions", "Buttons that do not belong to a row"],
            [
              "dashboard",
              "Counters and values on the overview. The first is the large number on the bot’s card",
            ],
            ["settings_schema", "A JSON Schema object for the settings form"],
            [
              "events",
              <>
                The event types you send: <C>type</C> and <C>title</C>
              </>,
            ],
          ]}
        />
      </DocsSection>

      <DocsSection
        id="resource"
        intro={
          <>
            A resource is a list your bot can return. Dots in a path go into
            nested objects, so <C>customer.name</C> reads the name inside
            customer.
          </>
        }
      >
        <DocsTable
          code
          head={keyHead}
          widths={keyWidths}
          rows={[
            ["id", "Used in links. Lowercase letters, digits, - and _"],
            [
              "request",
              <>
                Method, path, <C>cursor</C> or <C>none</C> for paging, and the
                default limit
              </>,
            ],
            ["rows_path", "Where the rows are in the response"],
            ["row_id_path", "Where the id is in a row"],
            ["columns", "Path, title and renderer of each column"],
            ["filters", "See Filters below"],
            [
              "detail",
              <>
                Optional. A path with <C>{"{id}"}</C> for one row
              </>,
            ],
            [
              "create, update",
              <>
                Optional. A path and an <C>input_schema</C>
              </>,
            ],
            ["row_actions", "Buttons on each row"],
            ["bulk_actions", "Buttons for the rows an operator ticks"],
          ]}
        />
      </DocsSection>

      <DocsSection
        id="renderers"
        intro="A renderer decides how a value looks. There are eleven. An unknown name falls back to text."
      >
        <DocsTable
          code
          head={["render", "Your bot sends", "The panel shows"]}
          widths={["w-41.5", "w-61.5", ""]}
          rows={[
            ["text", <C>"Blue mug"</C>, <Shown>Blue mug</Shown>],
            ["badge", <C>"paid"</C>, <Badge variant="secondary">paid</Badge>],
            [
              "percent",
              <>
                <C>0.75</C> or <C>75</C>
              </>,
              <Shown>
                <Progress
                  value={75}
                  max={100}
                  aria-label="75 percent"
                  className="h-1.5 w-16"
                />
                75%
              </Shown>,
            ],
            ["money", <C>1250000</C>, <Shown>1,250,000</Shown>],
            ["bytes", <C>91234567</C>, <Shown>87.0 MiB</Shown>],
            ["duration_ms", <C>192000</C>, <Shown>3m 12s</Shown>],
            [
              "datetime",
              <C>"2026-12-31T09:20:00Z"</C>,
              <Shown>Dec 31, 2026, 9:20 AM</Shown>,
            ],
            [
              "relative_time",
              <C>"2026-12-31T09:20:00Z"</C>,
              <Shown>2 min. ago</Shown>,
            ],
            [
              "bool",
              <C>true</C>,
              <HugeiconsIcon
                icon={CheckmarkCircle02Icon}
                strokeWidth={2}
                role="img"
                aria-label="Yes"
                className="size-5 text-success"
              />,
            ],
            [
              "user_id",
              <C>12345678</C>,
              <span className="type-caption inline-flex h-6 items-center gap-1.5 rounded-full bg-secondary px-3 font-bold text-foreground">
                12345678
                <HugeiconsIcon
                  icon={Copy01Icon}
                  strokeWidth={2}
                  aria-hidden
                  className="size-3.5"
                />
              </span>,
            ],
            [
              "link",
              <C>"https://t.me/durov"</C>,
              <span className="font-bold text-link">https://t.me/durov</span>,
            ],
          ]}
        />
      </DocsSection>

      <DocsSection
        id="filters"
        intro={
          <>
            A filter sends one query parameter to your bot. Your bot does the
            filtering. Give it either <C>options</C> or a <C>type</C>, never
            both. <DocLink to="/docs/rows#filters">Filter types</DocLink> has
            all of them.
          </>
        }
      >
        <CodeBlock
          language="json"
          code={`"filters": [
  { "param": "status", "title": "Status",
    "options": ["pending", "paid", "shipped"] },
  { "param": "q", "title": "Search", "type": "string" },
  { "param": "from", "title": "Created from", "type": "date" }
]`}
        />
      </DocsSection>

      <DocsSection
        id="actions"
        intro={
          <>
            With an <C>input_schema</C>, the button opens a form first. With{" "}
            <C>confirm</C>, it asks before it runs. See{" "}
            <DocLink to="/docs/actions">Actions and forms</DocLink>.
          </>
        }
      >
        <CodeBlock
          language="json"
          code={`{ "id": "ship", "title": "Ship", "method": "POST",
  "path": "/shop/orders/{id}/ship", "confirm": false,
  "input_schema": {
    "type": "object",
    "required": ["carrier", "tracking_code"],
    "properties": {
      "carrier": { "type": "string", "title": "Carrier",
                   "enum": ["post", "tipax", "courier"] },
      "tracking_code": { "type": "string", "title": "Tracking code" }
    }
  } }`}
        />
      </DocsSection>

      <DocsSection
        id="optional"
        intro="Add these when you need them. A document without them is still valid."
      >
        <DocsTable
          code
          head={["Key", "What you get"]}
          widths={keyWidths}
          rows={[
            [
              "charts",
              <DocLink to="/docs/charts">Charts on the overview</DocLink>,
            ],
            [
              "chat",
              <DocLink to="/docs/chat">
                A page with the private conversations
              </DocLink>,
            ],
            ["user_profile", "A profile card on every Telegram id. See below"],
            ["audience", "A builder for groups of users. See below"],
            [
              "related",
              <DocLink to="/docs/rows#related">Links between tables</DocLink>,
            ],
          ]}
        />
      </DocsSection>

      <DocsSection
        id="profile"
        intro={
          <>
            With <C>user_profile</C>, pointing at a Telegram id shows who it is.
            The panel asks the <C>detail</C> path of that resource, with the
            Telegram id as <C>{"{id}"}</C>.
          </>
        }
      >
        <CodeBlock
          language="json"
          code={`"user_profile": {
  "resource_id": "customers",
  "name": "name",
  "username": "username",
  "photo": "photo",
  "bio": "bio",
  "fields": [
    { "path": "spent_rial", "title": "Spent", "render": "money" }
  ]
}`}
        />
        <Note variant="warning" title="Never send a Telegram file URL">
          It contains your bot token. A photo must be inline, such as{" "}
          <C>data:image/jpeg;base64,…</C>. PNG and WebP work too, and the panel
          ignores anything else.
        </Note>
      </DocsSection>

      <DocsSection
        id="audience"
        intro={
          <>
            An audience is a set of conditions about your users. The operator
            builds it, the panel saves it, and your bot decides who matches. Use
            it to filter the users table, or in the form of a broadcast.
          </>
        }
      >
        <CodeBlock
          language="json"
          label="In the document"
          code={`"audience": {
  "resource_id": "customers",
  "param": "audience",
  "count_path": "matched",
  "fields": [
    { "field": "spent_rial", "title": "Spent", "type": "number" },
    { "field": "lang", "title": "Language", "type": "enum",
      "options": ["fa", "en"] }
  ]
}`}
        />
        <CodeBlock
          language="json"
          label="What your bot receives"
          code={`{ "match": "all", "rules": [
  { "field": "spent_rial", "op": "gte", "value": 1000000 },
  { "field": "lang", "op": "eq", "value": "fa" }
] }`}
        />
        <p className="type-body">
          The customers resource needs a filter with the same <C>param</C> and{" "}
          <C>"type": "audience"</C>. There the conditions arrive as JSON in the
          query. In a form, add an object field with <C>"format": "audience"</C>
          , and they arrive as an object. The <C>op</C> is <C>gte</C>,{" "}
          <C>lte</C>, <C>eq</C> or <C>neq</C>, and an enum has only the last
          two. With <C>count_path</C>, the builder shows how many users match.
        </p>
        <Note variant="warning" title="Refuse what you do not understand">
          Answer 400 to an unknown field, an unknown op or an empty list of
          rules. If you skip a rule, a broadcast reaches people it was not meant
          for.
        </Note>
      </DocsSection>

      <DocsSection
        id="validation"
        intro="The panel checks the structure when it fetches the document, and names the exact place of each problem."
      >
        <CodeBlock
          language="text"
          code={`resources[0].request.pagination: must be 'cursor' or 'none', got ""
resources[0].filters[1]: must have exactly one of 'options' or 'type'`}
        />
        <Note variant="info" title="Your current schema stays in use">
          A new document replaces the old one only after it passes validation
          and the dry run.
        </Note>
      </DocsSection>
    </DocsPage>
  )
}

function Shown({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-2.5 font-bold text-foreground">
      {children}
    </span>
  )
}
