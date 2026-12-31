import { CodeBlock, InlineCode as C } from "@/components/Code"
import { DocsPage, DocsSection } from "@/docs/DocsPage"
import { Note } from "@/docs/Note"

export function UpgradePage() {
  return (
    <DocsPage>
      <DocsSection
        id="backup"
        intro="Everything the panel knows is in Postgres. Redis holds only caches, sessions and rate limits."
      >
        <CodeBlock language="shell" code="sudo botmother backup" />
        <Note variant="warning" title="The backup contains ENC_KEY_1">
          The file holds the database and the key that encrypts the bot secrets.
          Keep it private, and copy it off the server.
        </Note>
      </DocsSection>

      <DocsSection
        id="panel"
        intro="The panel updates its database when it starts."
      >
        <CodeBlock language="shell" code="sudo botmother upgrade" />
        <p className="type-body">
          It backs up, moves to the latest release and keeps your settings. Add{" "}
          <C>--version 1.2.3</C> for a given one. To go back to an older version,
          restore the backup as well: an older panel may not know the newer
          database.
        </p>
      </DocsSection>

      <DocsSection
        id="bots"
        intro="Deploy the new version of your bot the way you always do, with the same id and secret. A panel ignores parts of a document that it does not know, which is why the panel goes first."
      />

      <DocsSection
        id="schema"
        intro="If the document changed, open the bot in the panel and choose Settings, then Update schema. The panel fetches it, tests every table and makes it active."
      >
        <Note variant="info" title="If a test fails, nothing changes">
          The current schema stays in use, and the page names each problem.
        </Note>
        <Note
          variant="warning"
          title="Do not delete the bot and connect it again"
        >
          That gives it a new id and secret, and an empty history.
        </Note>
        <p className="type-body">
          A paused bot has to be resumed before its schema can be updated.
        </p>
      </DocsSection>
    </DocsPage>
  )
}
