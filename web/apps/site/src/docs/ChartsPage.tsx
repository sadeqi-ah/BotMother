import { CodeBlock, InlineCode as C } from "@/components/Code"
import { DocLink } from "@/docs/DocLink"
import { DocsPage, DocsSection } from "@/docs/DocsPage"
import { DocsTable } from "@/docs/DocsTable"
import { Note } from "@/docs/Note"

export function ChartsPage() {
  return (
    <DocsPage>
      <DocsSection
        id="cards"
        intro={
          <>
            A card is one number. It counts events of one type, or shows a value
            from the answer of a resource. The first card is the large number on
            the bot’s own card.
          </>
        }
      >
        <CodeBlock
          language="json"
          code={`"dashboard": [
  { "title": "Users", "source": "resource",
    "resource_id": "customers", "field_path": "total",
    "render": "text" },
  { "title": "Orders", "source": "events",
    "event_type": "order.placed", "window_days": 7 }
]`}
        />
        <p className="type-body">
          <C>field_path</C> starts at the top of the answer, not at a row. Here
          the customers path returns <C>total</C> next to its rows. An event
          card also shows the change from the period before.
        </p>
      </DocsSection>

      <DocsSection
        id="declare"
        intro="A chart is a path in your bot. An operator picks 7, 30 or 90 days, and the panel asks for that many."
      >
        <CodeBlock
          language="json"
          code={`"charts": [
  { "id": "sales", "title": "Sales", "path": "/charts/sales",
    "kind": "daily", "render": "money" },
  { "id": "products", "title": "Best sellers",
    "path": "/charts/products", "kind": "category" }
]`}
        />
        <CodeBlock
          language="text"
          label="The request"
          code="GET /charts/sales?days=30"
        />
        <DocsTable
          code
          head={["Key", "What it holds"]}
          widths={["w-51.5", ""]}
          rows={[
            ["id", "Unique. Lowercase letters, digits, - and _"],
            [
              "path",
              <>
                Your bot must accept <C>days</C> from 1 to 366
              </>,
            ],
            [
              "kind",
              <>
                <C>daily</C> or <C>category</C>
              </>,
            ],
            [
              "render",
              <>
                <C>money</C>, <C>bytes</C> or <C>duration_ms</C>. Without it, a
                plain number
              </>,
            ],
          ]}
        />
      </DocsSection>

      <DocsSection
        id="daily"
        intro="One point for each day, oldest first. Include quiet days as 0. The large number above the chart is the sum."
      >
        <CodeBlock
          language="json"
          code={`{ "points": [
  { "x": "2026-12-29", "y": 4200000 },
  { "x": "2026-12-30", "y": 0 },
  { "x": "2026-12-31", "y": 1850000 }
] }`}
        />
        <CodeBlock
          language="go"
          code={`type point struct {
    X string \`json:"x"\`
    Y int64  \`json:"y"\`
}

bot.HandleFunc("GET /charts/sales",
    func(w http.ResponseWriter, r *http.Request) {
        days, _ := strconv.Atoi(r.URL.Query().Get("days"))
        days = min(max(days, 1), 366)
        points := []point{}
        for i := days - 1; i >= 0; i-- {
            day := time.Now().AddDate(0, 0, -i).Format(time.DateOnly)
            points = append(points, point{day, salesOn(day)})
        }
        botsdk.WriteJSON(w, 200, map[string]any{"points": points})
    })`}
        />
      </DocsSection>

      <DocsSection
        id="category"
        intro="One point for each name, in the order you want to see them. This is drawn as a list of bars."
      >
        <CodeBlock
          language="json"
          code={`{ "points": [
  { "x": "Blue mug", "y": 48 },
  { "x": "Notebook", "y": 31 }
] }`}
        />
        <Note variant="warning" title="y must be a number">
          One point with <C>"y": "48"</C> or null, and the panel shows an error
          in place of the chart.
        </Note>
        <p className="type-body">
          The panel keeps an answer for 30 seconds, like the{" "}
          <DocLink to="/docs/rows#limits">rows of a table</DocLink>.
        </p>
      </DocsSection>
    </DocsPage>
  )
}
