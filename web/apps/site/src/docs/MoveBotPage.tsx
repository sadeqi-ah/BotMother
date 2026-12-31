import { CodeBlock, InlineCode as C } from "@/components/Code"
import { DocLink } from "@/docs/DocLink"
import { DocsPage, DocsSection } from "@/docs/DocsPage"
import { DocsTable } from "@/docs/DocsTable"
import { Note } from "@/docs/Note"

export function MoveBotPage() {
  return (
    <DocsPage>
      <DocsSection
        id="copy"
        intro="Stop the bot first, so its data does not change while you copy it. Then copy the data and the env file to the new server."
      >
        <CodeBlock
          language="shell"
          label="The shop bot, in deploy/shopbot on the old server"
          code={`docker compose stop
docker run --rm -v botmother-shopbot_shopdata:/data \\
    -v "$PWD":/backup alpine \\
    tar czf /backup/shopdata.tgz -C /data .
scp .env shopdata.tgz root@NEW_SERVER:/root/BotMother/deploy/shopbot/`}
        />
      </DocsSection>

      <DocsSection
        id="start"
        intro={
          <>
            If the address changes, write the new one in <C>.env</C> before you
            start. For the shop bot, that is <C>BOT_DOMAIN</C> and{" "}
            <C>SHOPBOT_BASE_URL</C>. Keep the id and the secret.
          </>
        }
      >
        <CodeBlock
          language="shell"
          label="In deploy/shopbot on the new server"
          code={`docker compose create
docker run --rm -v botmother-shopbot_shopdata:/data \\
    -v "$PWD":/backup alpine \\
    tar xzf /backup/shopdata.tgz -C /data
docker compose up -d`}
        />
        <Note variant="warning" title="Leave the old bot off">
          Two copies with one Telegram token take updates from each other.
        </Note>
      </DocsSection>

      <DocsSection
        id="switch"
        intro="There are two ways. Choose the one that fits."
      >
        <DocsTable
          head={["The address", "What to do"]}
          widths={["w-51.5", ""]}
          rows={[
            [
              "Stays the same",
              "Point the DNS of the hostname at the new server. The panel needs no change",
            ],
            [
              "Is new",
              "Open the bot in the panel, choose Settings, and enter the new base URL under Connection",
            ],
          ]}
        />
        <p className="type-body">
          The panel asks for <C>/health</C> at the new address and switches only
          when the bot answers and accepts the signature.
        </p>
        <Note variant="info" title="Give each bot a hostname">
          With a name instead of an IP address, the next move is only a DNS
          change.
        </Note>
      </DocsSection>

      <DocsSection
        id="refused"
        intro="The panel keeps the old address and says why."
      >
        <DocsTable
          head={["You see", "Check"]}
          widths={["w-66.5", ""]}
          rows={[
            [
              "The bot did not answer",
              "Is it running, and can the panel’s server open that address? Try it with curl from there",
            ],
            [
              "Bot returned status 404 or 502",
              "Something answers there, but it is not the bot. Look at the proxy",
            ],
            [
              "Bot returned status 401",
              <>
                The secret in the bot’s env file. See{" "}
                <DocLink to="/docs/signing">Request signing</DocLink>
              </>,
            ],
          ]}
        />
      </DocsSection>
    </DocsPage>
  )
}
