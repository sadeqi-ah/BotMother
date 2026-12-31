import { CodeBlock, InlineCode as C } from "@/components/Code"
import { DocLink } from "@/docs/DocLink"
import { DocsPage, DocsSection } from "@/docs/DocsPage"
import { DocsTable } from "@/docs/DocsTable"
import { Note } from "@/docs/Note"

export function RowsPage() {
  return (
    <DocsPage>
      <DocsSection
        id="request"
        intro={
          <>
            For a resource with <C>"pagination": "cursor"</C>, the panel sends
            the page size, the cursor of the page, and the filters that are on.
          </>
        }
      >
        <CodeBlock
          language="text"
          label="The request"
          code="GET /orders?cursor=NTA&limit=50&status=paid"
        />
        <CodeBlock
          language="json"
          label="Your answer"
          code={`{
  "items": [{ "id": "o51", "status": "paid" }],
  "next_cursor": "MTAw"
}`}
        />
        <p className="type-body">
          <C>limit</C> is your <C>default_limit</C>, or 50 without one. An
          operator can pick another size, up to 200. With{" "}
          <C>"pagination": "none"</C>, the panel sends no <C>limit</C> and no{" "}
          <C>cursor</C>, and shows every row you return.
        </p>
        <Note variant="info" title="Answer without a limit, too">
          The dry run asks for each path with no query at all. Use your default
          page size when <C>limit</C> is missing.
        </Note>
      </DocsSection>

      <DocsSection
        id="cursor"
        intro={
          <>
            The cursor is your own text. The panel never reads it. It sends the
            same text back when someone opens the next page. Return{" "}
            <C>next_cursor</C> at the top level, and null on the last page.
          </>
        }
      >
        <CodeBlock
          language="go"
          label="With a database"
          code={`offset, limit := botsdk.Page(r, 50, 200)
orders, total := db.Orders(r.Context(), offset, limit)
botsdk.WriteJSON(w, 200, map[string]any{
    "items":       orders,
    "next_cursor": botsdk.NextCursor(offset, limit, total),
})`}
        />
        <p className="type-body">
          <C>Page</C> and <C>NextCursor</C> count from the start of the list. If
          rows arrive all the time, put the id of the last row in the cursor
          instead. Nothing is then skipped or shown twice.
        </p>
      </DocsSection>

      <DocsSection
        id="filters"
        intro={
          <>
            A filter has either <C>options</C> or a <C>type</C>. The value
            arrives as a query parameter with the name in <C>param</C>.
          </>
        }
      >
        <DocsTable
          code
          head={["Filter", "The operator sees", "Your bot receives"]}
          widths={["w-41.5", "w-61.5", ""]}
          rows={[
            [
              "options",
              "A list to pick from",
              "One of the options, as written",
            ],
            [
              "string",
              "The search field of the table, for the first one",
              "The text",
            ],
            [
              "date",
              "A calendar",
              <>
                <C>2026-12-31</C>. You decide whose midnight it means
              </>,
            ],
            [
              "select",
              "Names from another table",
              <>
                The <C>value</C> of the row they picked
              </>,
            ],
            [
              "audience",
              "A builder for conditions",
              <>
                JSON. See{" "}
                <DocLink to="/docs/schema#audience">Audiences</DocLink>
              </>,
            ],
          ]}
        />
        <CodeBlock
          language="json"
          label="A choice from another table"
          code={`{ "param": "plan_id", "title": "Plan", "type": "select",
  "x-options-from": {
    "resource_id": "plans", "value": "id", "label": "name"
  } }`}
        />
      </DocsSection>

      <DocsSection
        id="sorting"
        intro={
          <>
            Declare a filter named <C>sort</C>. Write each option as a column
            path, then <C>:asc</C> or <C>:desc</C>. The headers of those columns
            turn into sort buttons.
          </>
        }
      >
        <CodeBlock
          language="json"
          code={`{ "param": "sort", "title": "Sort",
  "options": ["placed_at:desc", "placed_at:asc",
              "total_rial:desc", "total_rial:asc"] }`}
        />
        <p className="type-body">
          If one option names a path that is not a column, the whole filter
          becomes an ordinary list.
        </p>
      </DocsSection>

      <DocsSection
        id="detail"
        intro={
          <>
            With <C>detail</C>, a row opens its own page. The panel puts the
            row’s id where <C>{"{id}"}</C> is.
          </>
        }
      >
        <CodeBlock
          language="json"
          code={`"detail": { "method": "GET", "path": "/orders/{id}" }`}
        />
        <p className="type-body">
          Return the row as one object, not inside <C>rows_path</C>. It may have
          more in it than the list does. Answer 404 for an id you do not know.
          An id cannot contain a slash or two dots in a row.
        </p>
      </DocsSection>

      <DocsSection
        id="related"
        intro="A related link opens another table, already filtered by a value of this row."
      >
        <CodeBlock
          language="json"
          label="On the customers resource"
          code={`"related": [
  { "title": "Orders", "resource_id": "orders",
    "param": "customer_id", "value_path": "tg_id" }
]`}
        />
        <p className="type-body">
          The other resource must declare a filter with that <C>param</C>. The
          link is left out for a row that has no value there.
        </p>
      </DocsSection>

      <DocsSection id="limits">
        <DocsTable
          head={["What", "How much"]}
          widths={["w-51.5", ""]}
          rows={[
            [
              "Cache",
              "The panel keeps an answer for 30 seconds. Any write through the panel clears it for that bot",
            ],
            ["Time to answer", "10 seconds"],
            ["Page size", "1 to 200 rows"],
            ["CSV export", "The first 10,000 rows of the filtered table"],
          ]}
        />
      </DocsSection>
    </DocsPage>
  )
}
