import { CodeBlock, InlineCode as C } from "@/components/Code"
import { DocLink } from "@/docs/DocLink"
import { DocsPage, DocsSection } from "@/docs/DocsPage"
import { DocsTable } from "@/docs/DocsTable"
import { newBot } from "@/lib/snippets"

export function GoSdkPage() {
  return (
    <DocsPage>
      <DocsSection
        id="install"
        intro={
          <>
            It needs Go 1.26 or newer.{" "}
            <DocLink to="/docs/connect">Connect your bot</DocLink> shows the
            steps in order. This page lists what is in the package.
          </>
        }
      >
        <CodeBlock
          language="shell"
          code="go get github.com/sadeqi-ah/botmother/pkg/botsdk"
        />
        <CodeBlock language="go" label="main.go" code={newBot} />
        <p className="type-body">
          <C>Handler()</C> is a normal <C>http.Handler</C>. It already serves{" "}
          <C>/schema</C> and <C>/health</C>. A plain request to <C>/health</C>{" "}
          is answered, one with a wrong signature is not.
        </p>
      </DocsSection>

      <DocsSection id="options">
        <DocsTable
          code
          head={["Option", "What it is"]}
          widths={["w-51.5", ""]}
          rows={[
            ["BotID, Secret", "Required. Both come from the panel"],
            [
              "Schema",
              <>
                Required. The document as JSON. You can leave out <C>bot_id</C>,
                and the SDK fills it in
              </>,
            ],
            [
              "PanelURL",
              "Needed for events, heartbeats and settings. Without it those calls return ErrNoPanel",
            ],
            [
              "Version",
              <>
                Shown in <C>/health</C>. The version in the document if you
                leave it out
              </>,
            ],
            ["DefaultConfig", "Settings to use until the first pull"],
            [
              "ConfigCachePath",
              "A file that keeps the settings over a restart",
            ],
            ["ConfigPollEvery", "How often to pull. 60 seconds"],
            [
              "HTTPClient",
              "For calls to the panel. The default waits 20 seconds",
            ],
            ["Logger", "slog.Default() if you leave it out"],
          ]}
        />
      </DocsSection>

      <DocsSection
        id="handlers"
        intro={
          <>
            Patterns are those of <C>net/http</C>, such as{" "}
            <C>{"GET /orders/{id}"}</C>. Read the id with <C>r.PathValue</C>.
          </>
        }
      >
        <DocsTable
          code
          head={["Method", "What it does"]}
          widths={["w-61.5", ""]}
          rows={[
            [
              "HandleFunc, Handle",
              "For reads. Checks the signature, then calls you",
            ],
            [
              "HandleWriteFunc, HandleWrite",
              <>
                For writes. Also makes sure that a{" "}
                <DocLink to="/docs/actions#repeats">repeated request</DocLink>{" "}
                runs once
              </>,
            ],
            ["HandleChat", "Serves the chat from your ChatStore"],
            [
              "Verify, Idempotent",
              "The same two checks alone, for a router of your own. Put Verify on the outside",
            ],
            ["Handler", "Everything above, to pass to your server"],
          ]}
        />
      </DocsSection>

      <DocsSection id="answers">
        <DocsTable
          code
          head={["Function", "What it does"]}
          widths={["w-61.5", ""]}
          rows={[
            ["WriteJSON(w, status, v)", "Answers with JSON"],
            [
              "WriteError(w, status, code, message, retryable)",
              "Answers with an error. The operator sees the message",
            ],
            [
              "Page(r, default, max)",
              "Reads limit and cursor, and returns an offset and a limit",
            ],
            [
              "NextCursor(offset, limit, total)",
              "The cursor of the next page, or nil on the last one",
            ],
            [
              "Slice(items, offset, limit)",
              "One page of a slice in memory, and its next cursor",
            ],
          ]}
        />
      </DocsSection>

      <DocsSection id="panel">
        <DocsTable
          code
          head={["Method", "What it does"]}
          widths={["w-61.5", ""]}
          rows={[
            [
              "Emit(ctx, events...)",
              <>
                Sends events in batches.{" "}
                <DocLink to="/docs/events#send">Send events</DocLink>
              </>,
            ],
            [
              "RunHeartbeats(ctx, nodes)",
              "Calls nodes every 30 seconds and sends the result, until ctx ends",
            ],
            ["Heartbeat(ctx, node)", "Sends one heartbeat"],
            ["RetireNode(ctx, id)", "The node stopped on purpose"],
            [
              "SetStatus(status, problems...)",
              <>
                Changes what <C>/health</C> says.{" "}
                <DocLink to="/docs/alerts#report">Report a problem</DocLink>
              </>,
            ],
          ]}
        />
        <p className="type-body">
          When the panel refuses a call, the error is a{" "}
          <C>*botsdk.PanelError</C> with a <C>Status</C>, a <C>Code</C> and a{" "}
          <C>Message</C>. Only the daily limit is different, and returns{" "}
          <C>ErrDailyCap</C>.
        </p>
        <CodeBlock
          language="go"
          code={`var refused *botsdk.PanelError
if errors.As(err, &refused) && refused.Status == 401 {
    log.Fatal("wrong bot id or secret")
}`}
        />
      </DocsSection>

      <DocsSection id="settings">
        <DocsTable
          code
          head={["Method", "What it does"]}
          widths={["w-61.5", ""]}
          rows={[
            [
              "RunConfig(ctx)",
              "Pulls now, then every 60 seconds, until ctx ends",
            ],
            [
              "Config()",
              <>
                The current values. Call <C>Decode(&s)</C> on them
              </>,
            ],
            ["OnConfig(fn)", "Calls fn with each new version"],
            ["PullConfig(ctx)", "Pulls once, and says if something changed"],
          ]}
        />
        <p className="type-body">
          See <DocLink to="/docs/settings#read">Read the values</DocLink> for an
          example.
        </p>
      </DocsSection>

      <DocsSection
        id="chat"
        intro={
          <>
            <C>ChatStore</C> is an interface with eight methods.{" "}
            <DocLink to="/docs/chat#store">Chat</DocLink> explains each one.
          </>
        }
      >
        <CodeBlock
          language="go"
          code={`type ChatStore interface {
    Conversations(ctx context.Context, q ChatQuery) (
        items []Conversation, next string, unread int, err error)
    Conversation(ctx context.Context, id string) (Conversation, error)
    Messages(ctx context.Context, id string, limit int, cursor string) (
        items []ChatMessage, next string, err error)
    Send(ctx context.Context, id, text, replyTo string) (ChatMessage, error)
    MarkRead(ctx context.Context, id, upTo string) error
    DeleteMessages(ctx context.Context, id string, messageIDs []string) error
    DeleteConversation(ctx context.Context, id string) error
    File(ctx context.Context, fileID string) (
        contentType string, body io.ReadCloser, err error)
}`}
        />
        <p className="type-body">
          <C>ChatCursor</C> and <C>ParseChatCursor</C> make cursors for a store
          that pages by offset. Return an empty cursor on the last page.
        </p>
      </DocsSection>
    </DocsPage>
  )
}
