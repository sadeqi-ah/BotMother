import { CodeBlock, InlineCode as C } from "@/components/Code"
import { DocsPage, DocsSection } from "@/docs/DocsPage"
import { DocsTable } from "@/docs/DocsTable"
import { Note } from "@/docs/Note"
import { pythonSign } from "@/lib/snippets"

export function SigningPage() {
  return (
    <DocsPage>
      <DocsSection
        id="message"
        intro="Four lines, joined with a newline and with none at the end. The signature is the HMAC-SHA256 of this text."
      >
        <CodeBlock
          language="text"
          code={`{METHOD}
{PATH_WITH_QUERY}
{X-Timestamp}
{sha256 of the body, in lowercase hex}`}
        />
        <DocsTable
          head={["Part", "Rule"]}
          widths={["w-51.5", ""]}
          rows={[
            ["Method", "Uppercase"],
            [
              "Path",
              "With the query, exactly as sent. Do not sort or encode it again",
            ],
            ["Timestamp", "Unix seconds, the same text as in the header"],
            ["Body", "The raw bytes. An empty body is hashed as well"],
            [
              "Key",
              "The secret as the panel shows it. It looks like hex, but do not decode it",
            ],
          ]}
        />
        <Note variant="info" title="A base URL with a path">
          The panel signs the path that comes after your base URL. If that URL
          is <C>https://example.com/bot</C>, your proxy must remove <C>/bot</C>{" "}
          before the request reaches the bot.
        </Note>
      </DocsSection>

      <DocsSection id="headers">
        <DocsTable
          code
          head={["Header", "Value"]}
          widths={["w-51.5", ""]}
          rows={[
            ["X-Bot-Id", "The id from the panel, a UUID"],
            ["X-Timestamp", "Unix seconds"],
            [
              "X-Signature",
              <>
                <C>sha256=</C> and the signature in hex
              </>,
            ],
            [
              "X-Idempotency-Key",
              "On every write to your bot. It is not part of the signature",
            ],
          ]}
        />
      </DocsSection>

      <DocsSection
        id="send"
        intro="This is all you need to send events, heartbeats and the request for settings."
      >
        <CodeBlock language="python" label="Python" code={pythonSign} />
        <CodeBlock
          language="python"
          label="Call the panel"
          code={`import time, urllib.request

def call_panel(method, path, body=b""):
    ts = str(int(time.time()))
    request = urllib.request.Request(
        PANEL_URL + path, method=method, data=body or None,
        headers={
            "Content-Type": "application/json",
            "X-Bot-Id": BOT_ID,
            "X-Timestamp": ts,
            "X-Signature": sign(SECRET, method, path, ts, body),
        })
    return urllib.request.urlopen(request, timeout=20)`}
        />
      </DocsSection>

      <DocsSection
        id="check"
        intro={
          <>
            Check every route except <C>/schema</C>, before you do anything else
            with the request. Answer 401 when this returns false.
          </>
        }
      >
        <CodeBlock
          language="python"
          label="Python"
          code={`def is_from_panel(method, path, headers, body):
    ts = headers.get("X-Timestamp", "")
    if headers.get("X-Bot-Id") != BOT_ID or not ts.isdecimal():
        return False
    if abs(time.time() - int(ts)) > 300:
        return False
    expected = sign(SECRET, method, path, ts, body)
    received = headers.get("X-Signature", "")
    return hmac.compare_digest(expected.encode(), received.encode())`}
        />
        <p className="type-body">
          Read the body as bytes before a framework parses it. JSON that was
          read and written again has a different hash.
        </p>
        <p className="type-body">
          <C>/health</C> may also answer a request without these headers, for
          the health check of a container. When the headers are there, check
          them. Test connection finds a wrong secret this way.
        </p>
      </DocsSection>

      <DocsSection
        id="test"
        intro="Your function must give this signature for this request."
      >
        <CodeBlock
          language="text"
          code={`secret     test-secret-key
method     POST
path       /api/v1/ingest/events?limit=50&cursor=abc
timestamp  1789600000
body       {"events":[]}

sha256=98f1b193278d90923df9b9e6f4089ca5e6a94d8adab3f8f3deb5677e809c77e0`}
        />
        <p className="type-body">
          <C>pkg/hmackit/testdata/hmac-vectors.json</C> in the repository has
          more, and some that must fail.
        </p>
      </DocsSection>

      <DocsSection id="refusals" intro="What the panel answers to a bot.">
        <DocsTable
          head={["Answer", "Why"]}
          widths={["w-51.5", ""]}
          rows={[
            [
              "401 unauthorized",
              "The id, the secret, the path or the time is wrong. The panel does not say which. The clocks may differ by 5 minutes at most",
            ],
            [
              "409 replayed",
              "This signature was already used. Two equal requests in the same second have the same signature, so wait a second and send it again",
            ],
            [
              "503 replay_store_unavailable",
              "The panel cannot reach Redis. Try again later",
            ],
          ]}
        />
      </DocsSection>

      <DocsSection
        id="rotate"
        intro="Open the bot in the panel, choose Settings, and press Change secret under HMAC secret. Owners and operators can do this."
      >
        <p className="type-body">
          The panel shows the new secret once. For the next 24 hours it also
          accepts the one before it from your bot. If you change it twice in a
          row, the first of the three no longer works.
        </p>
        <Note variant="warning" title="Change it in the bot right away">
          The panel signs with the new secret from that moment. Until your bot
          has it, the tables and buttons do not work, and the bot is shown as
          degraded.
        </Note>
      </DocsSection>
    </DocsPage>
  )
}
