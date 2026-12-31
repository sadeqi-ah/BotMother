import { CodeBlock, InlineCode as C } from "@/components/Code"
import { DocsPage, DocsSection } from "@/docs/DocsPage"
import { DocsTable } from "@/docs/DocsTable"
import { Note } from "@/docs/Note"
import { cloneAndStart } from "@/lib/snippets"

export function InstallPage() {
  return (
    <DocsPage>
      <DocsSection id="pick-a-way">
        <DocsTable
          head={["", "You need", "Good for"]}
          widths={["w-41.5", "w-66.5", ""]}
          rows={[
            ["Your laptop", "Docker", "Trying it, building a bot"],
            ["A server", "Docker, a domain, ports 80 and 443", "Most teams"],
            [
              "Without Docker",
              "Debian or Ubuntu, Postgres 13 or newer",
              "A server that already runs a bot",
            ],
          ]}
        />
      </DocsSection>

      <DocsSection
        id="on-your-laptop"
        intro={
          <>
            This starts the panel, Postgres and Redis. Then open{" "}
            <C>http://localhost:8080</C>.
          </>
        }
      >
        <CodeBlock language="shell" code={cloneAndStart} />
        <Note variant="info" title="First sign-in">
          The local setup creates admin@botmother.local with the password
          changeme. Use it on your laptop only.
        </Note>
      </DocsSection>

      <DocsSection
        id="on-a-server"
        intro="Point a domain at the server first. Caddy gets the certificate for you."
      >
        <CodeBlock
          language="shell"
          code={`cd deploy/panel
cp .env.example .env     # fill it in, see the table below
docker compose up -d`}
        />
        <DocsTable
          code
          head={["In .env", "What to put there"]}
          widths={["w-66.5", ""]}
          rows={[
            [
              "PANEL_DOMAIN",
              <>
                The hostname, for example <C>panel.example.com</C>
              </>,
            ],
            [
              "POSTGRES_PASSWORD",
              <>
                A random value: <C>openssl rand -hex 24</C>
              </>,
            ],
            [
              "ENC_KEY_1",
              <>
                Exactly 32 bytes: <C>openssl rand -hex 16</C>
              </>,
            ],
            ["BOOTSTRAP_ADMIN_EMAIL", "The first owner"],
            ["BOOTSTRAP_ADMIN_PASSWORD", "Their first password"],
            [
              "BOTMOTHER_TAG",
              <>
                Until the first release is out, set <C>edge</C>
              </>,
            ],
          ]}
        />
        <Note variant="warning" title="Keep a copy of ENC_KEY_1 somewhere else">
          It encrypts every bot secret. If you lose it, you have to connect
          every bot again.
        </Note>
      </DocsSection>

      <DocsSection
        id="without-docker"
        intro="The panel is also one binary that runs under systemd. Build it on your laptop, then copy it over."
      >
        <CodeBlock
          language="shell"
          label="On your laptop"
          code={`make panel-linux        # LINUX_ARCH=arm64 for an ARM server
scp bin/botmother-panel-linux-amd64 deploy/bare-metal/* \\
    root@SERVER:/root/botmother/`}
        />
        <CodeBlock
          language="shell"
          label="On the Postgres server (here, the same one)"
          code="bash /root/botmother/db-setup.sh 127.0.0.1"
        />
        <CodeBlock
          language="shell"
          label="On the server"
          code={`bash /root/botmother/install.sh \\
    /root/botmother/botmother-panel-linux-amd64`}
        />
        <p className="type-body">
          The panel listens on <C>127.0.0.1:8090</C>, so nothing is public yet.
          Open it through an SSH tunnel, or put it behind the proxy you already
          use.
        </p>
      </DocsSection>

      <DocsSection
        id="sign-in"
        intro={
          <>
            Sign in as the first owner and change the password. Then remove both{" "}
            <C>BOOTSTRAP_ADMIN</C> lines from the env file.
          </>
        }
      />
    </DocsPage>
  )
}
