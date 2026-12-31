import { CodeBlock, InlineCode as C } from "@/components/Code"
import { DocsPage, DocsSection } from "@/docs/DocsPage"
import { DocsTable } from "@/docs/DocsTable"
import { Note } from "@/docs/Note"

export function ChatPage() {
  return (
    <DocsPage>
      <DocsSection
        id="declare"
        intro={
          <>
            Add <C>chat</C> to the top level of the document. The panel then
            shows a Chat page, and asks for everything on it under this path.
          </>
        }
      >
        <CodeBlock
          language="json"
          code={`"chat": { "path": "/chat", "title": "Chat" }`}
        />
        <p className="type-body">
          The path has no placeholder and no slash at the end. Telegram does not
          give a bot its old messages, so your bot has to store each message as
          it comes in and goes out.
        </p>
      </DocsSection>

      <DocsSection
        id="store"
        intro={
          <>
            Write a type with the methods of <C>botsdk.ChatStore</C>, over the
            place where you keep the messages. <C>HandleChat</C> serves all the
            endpoints from it.
          </>
        }
      >
        <CodeBlock
          language="go"
          code={`var store botsdk.ChatStore = &myChat{db: db}
bot.HandleChat("/chat", store) // the chat.path of the document`}
        />
        <DocsTable
          code
          head={["Method", "What it does"]}
          widths={["w-51.5", ""]}
          rows={[
            [
              "Conversations",
              "One page of people, latest activity first, and how many have unread messages in all",
            ],
            ["Conversation", "One person"],
            ["Messages", "One page of messages, newest first"],
            ["Send", "Sends a text on Telegram and returns the stored message"],
            ["MarkRead", "Everything up to this message has been read"],
            ["DeleteMessages", "Removes some messages from your store"],
            ["DeleteConversation", "Removes all messages of one person"],
            ["File", "Opens an attachment"],
          ]}
        />
        <p className="type-body">
          Return <C>botsdk.ErrNotFound</C> for a 404. Wrap{" "}
          <C>botsdk.ErrRefused</C> with a reason to answer 400, and the operator
          sees the reason.
        </p>
        <CodeBlock
          language="go"
          code={`return botsdk.ChatMessage{},
    fmt.Errorf("%w: this person blocked the bot", botsdk.ErrRefused)`}
        />
      </DocsSection>

      <DocsSection
        id="endpoints"
        intro={
          <>
            Without the SDK, serve these yourself, under <C>chat.path</C>. The
            writes carry an idempotency key like any other.
          </>
        }
      >
        <DocsTable
          code
          head={["Request", "Answer"]}
          widths={["w-66.5", ""]}
          rows={[
            [
              "GET /conversations",
              <>
                <C>items</C>, <C>next_cursor</C> and <C>unread</C>. The query
                can have <C>limit</C>, <C>cursor</C>, <C>q</C> and{" "}
                <C>unread=1</C>
              </>,
            ],
            [
              "GET /conversations/{id}",
              "A conversation. Also for a known user who never wrote",
            ],
            [
              "GET /conversations/{id}/messages",
              <>
                <C>items</C>, newest first, and <C>next_cursor</C>
              </>,
            ],
            [
              "POST /conversations/{id}/messages",
              <>
                Receives <C>text</C> and maybe <C>reply_to</C>. Returns{" "}
                <C>{'{ "message": … }'}</C>
              </>,
            ],
            [
              "POST /conversations/{id}/read",
              <>
                Receives <C>up_to</C>, a message id
              </>,
            ],
            [
              "POST /conversations/{id}/messages/delete",
              <>
                Receives <C>ids</C>, 1 to 200 of them. Refuse an empty list
              </>,
            ],
            ["POST /conversations/{id}/delete", "Removes every message"],
            ["GET /files/{file_id}", "The bytes, with their Content-Type"],
          ]}
        />
        <p className="type-body">
          <C>unread</C> in the first answer is the number of conversations with
          unread messages, whatever the filters are. A text has at most 4096
          characters.
        </p>
      </DocsSection>

      <DocsSection
        id="conversation"
        intro={
          <>
            The <C>id</C> is the Telegram user id, as a string. <C>last</C> is
            null for someone who never wrote.
          </>
        }
      >
        <CodeBlock
          language="json"
          code={`{
  "id": "12345678",
  "name": "Sara",
  "username": "sara",
  "unread": 2,
  "last": {
    "from": "user", "kind": "text",
    "text": "Is it in stock?", "at": "2026-12-31T09:20:00Z"
  }
}`}
        />
      </DocsSection>

      <DocsSection id="message">
        <CodeBlock
          language="json"
          code={`{
  "id": "981",
  "from": "user",
  "kind": "photo",
  "text": "This one",
  "at": "2026-12-31T09:21:00Z",
  "reply_to": {
    "id": "980", "from": "bot", "kind": "text", "text": "Which one?"
  },
  "file": { "id": "f_77", "mime": "image/jpeg", "size": 184320 }
}`}
        />
        <DocsTable
          code
          head={["Key", "What it holds"]}
          widths={["w-41.5", ""]}
          rows={[
            [
              "from",
              <>
                <C>user</C>, <C>bot</C>, or <C>operator</C> for a message sent
                from the panel
              </>,
            ],
            [
              "kind",
              <>
                <C>text</C>, <C>photo</C>, <C>video</C>, <C>video_note</C>,{" "}
                <C>animation</C>, <C>voice</C>, <C>audio</C>, <C>document</C>,{" "}
                <C>sticker</C>, <C>contact</C> or <C>location</C>. Any other
                kind is shown by its name
              </>,
            ],
            ["edited", "Optional. true if the person changed it later"],
            [
              "status",
              <>
                Optional. <C>pending</C> or <C>failed</C>, with the reason in{" "}
                <C>error</C>
              </>,
            ],
            ["reply_to", "Optional. The message it answers"],
            [
              "file",
              <>
                Optional. <C>id</C>, <C>name</C>, <C>mime</C>, <C>size</C> and{" "}
                <C>duration</C> in seconds
              </>,
            ],
          ]}
        />
        <p className="type-body">
          Ids of conversations, messages and files have 1 to 64 letters, digits,
          - or _.
        </p>
      </DocsSection>

      <DocsSection
        id="files"
        intro="Your bot downloads the file from Telegram and passes on the bytes. Pictures, video and audio play in the panel. Everything else is a download."
      >
        <Note variant="warning" title="Never send a Telegram file URL">
          It contains your bot token. Keep it out of error messages, too.
        </Note>
        <p className="type-body">
          Telegram gives a bot files of up to 20 MB. For a larger one, leave out
          the <C>id</C> of the file, and the panel shows it without a download.
          The panel waits up to 2 minutes and accepts up to 64 MB.
        </p>
      </DocsSection>

      <DocsSection id="privacy">
        <DocsTable
          head={["Question", "Answer"]}
          widths={["w-51.5", ""]}
          rows={[
            [
              "Who can read",
              "Owners and operators. Viewers cannot open the page",
            ],
            [
              "What the panel keeps",
              "No messages and no files. When the bot is down, the chat is too",
            ],
            [
              "What the audit log says",
              "Who sent or deleted something, and in which conversation. Never the text",
            ],
            [
              "What deleting does",
              "Removes your bot’s copy. The messages stay in Telegram",
            ],
          ]}
        />
      </DocsSection>
    </DocsPage>
  )
}
