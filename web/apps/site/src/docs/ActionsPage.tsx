import { CodeBlock, InlineCode as C } from "@/components/Code"
import { DocLink } from "@/docs/DocLink"
import { DocsPage, DocsSection } from "@/docs/DocsPage"
import { DocsTable } from "@/docs/DocsTable"
import { Note } from "@/docs/Note"

export function ActionsPage() {
  return (
    <DocsPage>
      <DocsSection
        id="buttons"
        intro={
          <>
            All three are a <C>POST</C> and have the same keys: <C>id</C>,{" "}
            <C>title</C>, <C>method</C>, <C>path</C>, <C>confirm</C> and an
            optional <C>input_schema</C>.
          </>
        }
      >
        <DocsTable
          code
          head={["Where", "What it is for"]}
          widths={["w-51.5", ""]}
          rows={[
            [
              "row_actions",
              <>
                One row. The path has <C>{"{id}"}</C>
              </>,
            ],
            [
              "bulk_actions",
              <>
                The rows an operator ticks. The path has no <C>{"{id}"}</C>
              </>,
            ],
            [
              "global_actions",
              "The whole bot. At the top level of the document",
            ],
          ]}
        />
        <CodeBlock
          language="json"
          label="A bulk action"
          code={`"bulk_actions": [
  { "id": "message", "title": "Send message", "method": "POST",
    "path": "/customers/message", "confirm": true,
    "ids_param": "customer_ids",
    "input_schema": {
      "type": "object",
      "required": ["text"],
      "properties": {
        "text": { "type": "string", "title": "Message",
                  "format": "textarea" }
      }
    } }
]`}
        />
        <CodeBlock
          language="json"
          label="What your bot receives"
          code={`{ "text": "We are open again.", "customer_ids": [101, 102] }`}
        />
        <Note variant="warning" title="Refuse an empty list">
          The panel sends 1 to 1000 ids. Your bot must still answer 400 to an
          empty or missing list, and never read it as “everyone”.
        </Note>
      </DocsSection>

      <DocsSection
        id="fields"
        intro={
          <>
            An <C>input_schema</C> is a JSON Schema object with one level of
            fields. <C>title</C> is the label, <C>description</C> is the hint
            below it, and <C>default</C> fills the field in.
          </>
        }
      >
        <DocsTable
          code
          head={["In the schema", "The operator sees"]}
          widths={["w-66.5", ""]}
          rows={[
            ["string", "A text field"],
            ["string, format textarea", "A text field with several lines"],
            [
              "string, format date-time",
              <>
                A date and time. Sent in UTC, as in{" "}
                <C>2026-12-31T09:20:00.000Z</C>
              </>,
            ],
            ["string, format secret", "A password field"],
            ["string with enum", "A list to pick from"],
            ["integer, number", "A number field"],
            ["boolean", "A switch. Off is sent as false"],
            ["array of string or integer", "Tags"],
            ["array, items with enum", "Several choices to turn on"],
            [
              "object, format audience",
              <>
                The conditions builder. See{" "}
                <DocLink to="/docs/schema#audience">Audiences</DocLink>
              </>,
            ],
          ]}
        />
        <p className="type-body">
          If a form has any other kind of field, the operator gets a JSON editor
          for the whole form.
        </p>
        <Note variant="warning" title="Check every value in your bot">
          The panel marks required fields, but it does not enforce{" "}
          <C>required</C>, <C>minimum</C> or <C>maximum</C>. Your bot decides
          what is valid.
        </Note>
      </DocsSection>

      <DocsSection
        id="choices"
        intro={
          <>
            With <C>x-options-from</C>, the choices are the rows of another
            resource. The operator sees <C>label</C> and your bot receives{" "}
            <C>value</C>. It works on a string, a number, or a list of them.
          </>
        }
      >
        <CodeBlock
          language="json"
          code={`"plan_ids": {
  "type": "array", "title": "Plans",
  "items": { "type": "integer" },
  "x-options-from": {
    "resource_id": "plans", "value": "id", "label": "name"
  }
}`}
        />
        <p className="type-body">
          The panel lists up to 1000 rows. If it cannot load them, the operator
          can still type the ids.
        </p>
      </DocsSection>

      <DocsSection
        id="create-edit"
        intro={
          <>
            <C>create</C> adds a button above the table and <C>update</C> adds
            Edit to each row.
          </>
        }
      >
        <CodeBlock
          language="json"
          code={`"create": {
  "method": "POST", "path": "/products", "label": "New product",
  "input_schema": {
    "type": "object",
    "required": ["title"],
    "properties": {
      "title": { "type": "string", "title": "Title" },
      "active": { "type": "boolean", "title": "On sale",
                  "default": true }
    }
  }
},
"update": {
  "method": "PATCH", "path": "/products/{id}",
  "input_schema": {
    "type": "object",
    "properties": {
      "title": { "type": "string", "title": "Title" },
      "sale_ends": { "type": "string", "title": "Sale ends",
                     "format": "date-time", "nullable": true }
    }
  }
}`}
        />
        <DocsTable
          head={["In an edit form", "What happens"]}
          widths={["w-51.5", ""]}
          rows={[
            [
              "First values",
              <>
                Come from <C>detail</C>, or from the row if there is none. The
                names must be the same as in the form
              </>,
            ],
            [
              "What is sent",
              "Only the fields that changed. Leave the others as they are",
            ],
            [
              "An emptied field",
              <>
                Is not sent. With <C>"nullable": true</C>, and for every date,
                it is sent as null. An emptied list is sent as <C>[]</C>
              </>,
            ],
            [
              "A secret",
              <>
                Never put it in the row. Send <C>"x-secret-set": true</C> on the
                field to say that you have one. Blank keeps it and Clear sends
                null
              </>,
            ],
          ]}
        />
        <p className="type-body">
          When rows do not share the same fields, such as payment gateways, use{" "}
          <C>input_schema_path</C> in place of <C>input_schema</C>. It is a path
          in the row to a JSON Schema for that row alone.
        </p>
      </DocsSection>

      <DocsSection
        id="answers"
        intro="Answer with any 2xx status and JSON, or an empty body. The panel then loads the table again. To refuse, send an error with a message for the operator."
      >
        <CodeBlock
          language="go"
          code={`botsdk.WriteError(w, 409, "already_shipped",
    "This order was already shipped.", false)`}
        />
        <CodeBlock
          language="json"
          label="The same in JSON"
          code={`{ "error": {
    "code": "already_shipped",
    "message": "This order was already shipped.",
    "retryable": false } }`}
        />
        <p className="type-body">
          The operator sees the message, up to 300 characters. Keep secrets out
          of it. Your bot has 20 seconds to answer, so start longer work and
          answer at once.
        </p>
      </DocsSection>

      <DocsSection
        id="repeats"
        intro={
          <>
            A double click or a retry sends the same <C>X-Idempotency-Key</C>{" "}
            again. The work must run only once. <C>HandleWriteFunc</C> does this
            for you.
          </>
        }
      >
        <DocsTable
          head={["The request", "The answer"]}
          widths={["w-66.5", ""]}
          rows={[
            ["No key", "400. The write does not run"],
            ["A new key", "Run it, and remember the answer"],
            [
              "The same key and request",
              <>
                The remembered answer, with <C>Idempotent-Replayed: true</C>
              </>,
            ],
            ["The same key, another request", "422. The write does not run"],
            ["The first try ended in 5xx", "Run it again"],
          ]}
        />
        <Note variant="info" title="The SDK remembers in memory">
          It keeps answers for 24 hours and forgets them on a restart. For
          something that must never run twice, such as a refund, also check the
          state in your database.
        </Note>
      </DocsSection>
    </DocsPage>
  )
}
