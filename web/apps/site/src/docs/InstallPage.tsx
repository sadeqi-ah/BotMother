import { CodeBlock, InlineCode as C } from "@/components/Code"
import { DocsPage, DocsSection } from "@/docs/DocsPage"
import { DocsTable } from "@/docs/DocsTable"
import { Note } from "@/docs/Note"
import { cloneAndStart, installScript } from "@/lib/snippets"

export function InstallPage() {
  return (
    <DocsPage>
      <DocsSection id="pick-a-way">
        <DocsTable
          head={["", "You need", "Good for"]}
          widths={["w-41.5", "w-66.5", ""]}
          rows={[
            ["Your laptop", "Docker", "Trying it, building a bot"],
            ["A server", "Debian or Ubuntu with Docker", "Most teams"],
            [
              "Without Docker",
              "Debian or Ubuntu",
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
        intro="One command installs the panel. For HTTPS, point a domain at the server first."
      >
        <CodeBlock
          language="shell"
          code={`curl -fsSL ${installScript} | sudo bash`}
        />
        <DocsTable
          head={["It asks", "What to answer"]}
          widths={["w-66.5", ""]}
          rows={[
            ["Docker or native", "docker, if Docker is installed"],
            [
              "Domain",
              <>
                For example <C>panel.example.com</C>. Empty: localhost only
              </>,
            ],
            ["First owner's email", "What you sign in with"],
          ]}
        />
        <p className="type-body">
          It makes the keys and passwords itself, starts the panel and prints
          your first password. With a domain, open ports 80 and 443: Caddy gets
          the certificate. If they are taken, the panel waits on{" "}
          <C>127.0.0.1:8090</C> for your own proxy.
        </p>
        <Note variant="warning" title="Keep a copy of ENC_KEY_1 somewhere else">
          It encrypts every bot secret. If you lose it, you have to connect
          every bot again. It is in <C>/opt/botmother/.env</C>, or in{" "}
          <C>/etc/botmother/panel.env</C> without Docker.
        </Note>
      </DocsSection>

      <DocsSection
        id="without-docker"
        intro="The same command installs Postgres, Redis and the panel as a systemd service."
      >
        <CodeBlock
          language="shell"
          code={`curl -fsSL ${installScript} |
    sudo bash -s -- --mode native`}
        />
        <p className="type-body">
          To use a Postgres server you already run, add{" "}
          <C>--database-url</C>.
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
