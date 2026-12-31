import { InlineCode as C } from "@/components/Code"
import { DocLink } from "@/docs/DocLink"
import { DocsPage, DocsSection } from "@/docs/DocsPage"
import { DocsTable } from "@/docs/DocsTable"

const head = ["render", "Your bot sends", "How it is shown"]
const widths = ["w-41.5", "w-51.5", ""]

export function RenderersPage() {
  return (
    <DocsPage>
      <DocsSection
        id="words"
        intro={
          <>
            <DocLink to="/docs/schema#renderers">Schema document</DocLink> has a
            picture of each one. This page has the rules.
          </>
        }
      >
        <DocsTable
          code
          head={head}
          widths={widths}
          rows={[
            [
              "text",
              "Any value",
              "As it is. Persian and Arabic are read from the right",
            ],
            [
              "badge",
              "A short word",
              "A label with one of three colors. The same word always gets the same color, but you cannot pick it",
            ],
            [
              "bool",
              "true or false",
              "A check mark for true, a dash for false",
            ],
          ]}
        />
      </DocsSection>

      <DocsSection
        id="numbers"
        intro="Send plain numbers. The browser of the operator decides on separators and digits."
      >
        <DocsTable
          code
          head={head}
          widths={widths}
          rows={[
            [
              "money",
              <C>1250000</C>,
              <>
                <C>1,250,000</C>, without a currency. Put it in the title of the
                column
              </>,
            ],
            [
              "percent",
              <>
                <C>0.75</C> or <C>75</C>
              </>,
              "A bar and a number. From above 0 up to 1 is a fraction, so 1 is 100%. To show 1%, send 0.01",
            ],
            [
              "bytes",
              "Bytes",
              <>
                <C>87.0 MiB</C>. A unit is 1024 of the one before
              </>,
            ],
            [
              "duration_ms",
              "Milliseconds",
              <>
                <C>850ms</C>, <C>12.4s</C>, <C>3m 12s</C> or <C>2h 05m</C>
              </>,
            ],
          ]}
        />
      </DocsSection>

      <DocsSection
        id="times"
        intro={
          <>
            Send RFC 3339 with a time zone, such as <C>2026-12-31T09:20:00Z</C>.
            Unix time in milliseconds works, too, but not in seconds.
          </>
        }
      >
        <DocsTable
          code
          head={head}
          widths={widths}
          rows={[
            [
              "datetime",
              "A time",
              "Date and time, in the operator’s time zone",
            ],
            [
              "relative_time",
              "A time",
              "How long ago. A time in the future is shown as “in 2 hours”",
            ],
          ]}
        />
      </DocsSection>

      <DocsSection id="people">
        <DocsTable
          code
          head={head}
          widths={widths}
          rows={[
            [
              "user_id",
              "A Telegram id",
              <>
                A button that copies it. With a{" "}
                <DocLink to="/docs/schema#profile">profile card</DocLink>,
                pointing at it shows who it is
              </>,
            ],
            [
              "link",
              "A full address",
              "A link in a new tab. Anything without http:// or https:// stays plain text",
            ],
          ]}
        />
      </DocsSection>

      <DocsSection id="empty">
        <DocsTable
          head={["Your bot sends", "The panel shows"]}
          widths={["w-66.5", ""]}
          rows={[
            ["null, an empty text or no key", "A dash"],
            ["0", "0"],
            ["A value the renderer cannot read", "The value as it is"],
            [
              "A renderer name that does not exist",
              "Plain text, and a warning when you fetch the schema",
            ],
          ]}
        />
        <p className="type-body">
          A chart knows only <C>money</C>, <C>bytes</C> and <C>duration_ms</C>.
        </p>
      </DocsSection>
    </DocsPage>
  )
}
