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
        <CodeBlock
          language="shell"
          label="In deploy/panel"
          code={`docker compose exec -T postgres \\
    pg_dump -U botmother botmother > botmother.sql`}
        />
        <Note variant="warning" title="Keep ENC_KEY_1 with the backup">
          The bot secrets in the database are encrypted with it. A backup
          without the key cannot reach any bot.
        </Note>
      </DocsSection>

      <DocsSection
        id="panel"
        intro="The panel updates its database when it starts."
      >
        <CodeBlock
          language="shell"
          label="With Docker, in deploy/panel"
          code={`docker compose pull
docker compose up -d`}
        />
        <p className="type-body">
          <C>BOTMOTHER_TAG</C> in <C>.env</C> picks the version. In production,
          set an exact one and change it when you are ready.
        </p>
        <CodeBlock
          language="shell"
          label="Without Docker, on your laptop"
          code={`make panel-linux
scp bin/botmother-panel-linux-amd64 deploy/bare-metal/* \\
    root@SERVER:/root/botmother/`}
        />
        <CodeBlock
          language="shell"
          label="Then on the server"
          code={`bash /root/botmother/install.sh \\
    /root/botmother/botmother-panel-linux-amd64`}
        />
        <p className="type-body">
          The script keeps your env file. To go back to an older version,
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
