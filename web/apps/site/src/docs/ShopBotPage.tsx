import { CodeBlock, InlineCode as C } from "@/components/Code"
import { DocsPage, DocsSection } from "@/docs/DocsPage"
import { DocsTable } from "@/docs/DocsTable"
import { Note } from "@/docs/Note"

export function ShopBotPage() {
  return (
    <DocsPage>
      <DocsSection
        id="register"
        intro={
          <>
            Start the panel on your laptop first. In the panel, choose Connect a
            bot and enter the base URL <C>http://shopbot:8082</C>. That is the
            name of the bot inside Docker, not an address for your browser.
          </>
        }
      />

      <DocsSection
        id="start"
        intro={
          <>
            Put the id and the secret in a file named <C>.env</C> at the top of
            the repository, then start the bot beside the panel.
          </>
        }
      >
        <CodeBlock
          language="env"
          label=".env"
          code={`SHOPBOT_BOT_ID=paste-the-id-here
SHOPBOT_SECRET=paste-the-secret-here`}
        />
        <CodeBlock
          language="shell"
          code="docker compose --profile shop up -d --build"
        />
      </DocsSection>

      <DocsSection
        id="activate"
        intro="Back in the panel, fetch the schema, run the dry run and choose Activate. The shop’s pages appear in the menu."
      />

      <DocsSection
        id="what-you-get"
        intro="Demo shoppers place and pay for orders on their own, so the numbers move while you look."
      >
        <DocsTable
          head={["In the panel", "Comes from"]}
          widths={["w-66.5", ""]}
          rows={[
            [
              "Four tables",
              <>
                <C>resources</C>: orders, catalog, customers and coupons
              </>,
            ],
            [
              "Numbers on the overview",
              <>
                <C>dashboard</C>: users, orders, revenue and orders to ship
              </>,
            ],
            [
              "A broadcast button",
              <>
                <C>global_actions</C>
              </>,
            ],
            [
              "The timeline",
              <>
                <C>events</C>: placed, paid, shipped, stock low and others
              </>,
            ],
            [
              "A settings form",
              <>
                <C>settings_schema</C>
              </>,
            ],
          ]}
        />
        <Note variant="info" title="Real customers">
          Set SHOPBOT_TELEGRAM_TOKEN in the same file and the bot serves people
          on Telegram. The demo shoppers then stop.
        </Note>
      </DocsSection>
    </DocsPage>
  )
}
