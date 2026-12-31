import { CodeBlock, InlineCode as C } from "@/components/Code"
import { DocLink } from "@/docs/DocLink"
import { DocsPage, DocsSection } from "@/docs/DocsPage"
import { DocsTable } from "@/docs/DocsTable"
import { Note } from "@/docs/Note"

export function SettingsPage() {
  return (
    <DocsPage>
      <DocsSection
        id="declare"
        intro={
          <>
            Add a <C>settings_schema</C> to the top level of the document. The
            fields are the same as in{" "}
            <DocLink to="/docs/actions#fields">any other form</DocLink>.
          </>
        }
      >
        <CodeBlock
          language="json"
          code={`"settings_schema": {
  "type": "object",
  "properties": {
    "store_open": {
      "type": "boolean", "title": "Store open",
      "description": "When off, the bot refuses new orders",
      "default": true
    },
    "welcome_text": {
      "type": "string", "title": "Welcome message",
      "format": "textarea", "default": "Welcome to the shop!"
    },
    "max_items": {
      "type": "integer", "title": "Units per order",
      "minimum": 1, "default": 10
    }
  }
}`}
        />
        <p className="type-body">
          The form is on the bot’s Settings page. Owners and operators can save
          it, viewers can read it, and every change is in the audit log.
        </p>
      </DocsSection>

      <DocsSection
        id="read"
        intro="The bot asks for the values at the start and then every 60 seconds. A saved change therefore takes up to a minute to arrive."
      >
        <CodeBlock
          language="go"
          code={`type Settings struct {
    StoreOpen   bool   \`json:"store_open"\`
    WelcomeText string \`json:"welcome_text"\`
    MaxItems    int    \`json:"max_items"\`
}

go bot.RunConfig(ctx)

// At the start of each job:
s := Settings{StoreOpen: true, WelcomeText: "Welcome!", MaxItems: 10}
if err := bot.Config().Decode(&s); err != nil {
    log.Print(err)
}`}
        />
        <Note variant="warning" title="Set your defaults in the code, too">
          Until someone saves the form, the panel sends no values at all. The{" "}
          <C>default</C> in the document only fills in the form. Decode over
          your own defaults, as above.
        </Note>
        <p className="type-body">
          To do something the moment a new version arrives, register{" "}
          <C>bot.OnConfig</C> before <C>RunConfig</C>.
        </p>
      </DocsSection>

      <DocsSection
        id="offline"
        intro={
          <>
            Your bot keeps the last values it got. Set <C>ConfigCachePath</C>{" "}
            and they also survive a restart while the panel is down.
          </>
        }
      >
        <CodeBlock
          language="go"
          code={`bot, err := botsdk.New(botsdk.Options{
    // ...
    ConfigCachePath: "/var/lib/mybot/config.json",
    DefaultConfig: &botsdk.ConfigSnapshot{
        Values: []byte(\`{"store_open": true}\`),
    },
})`}
        />
        <p className="type-body">
          The bot uses the file if there is one, and <C>DefaultConfig</C> if
          not.
        </p>
      </DocsSection>

      <DocsSection
        id="secrets"
        intro={
          <>
            A field with <C>"format": "secret"</C> can be set and cleared in the
            panel, but nobody can read it again.
          </>
        }
      >
        <Note variant="warning" title="A secret setting never reaches your bot">
          The panel leaves secret fields out of the values it sends. If the bot
          needs a key, put it in the bot’s own environment.
        </Note>
        <p className="type-body">
          To let operators change a key from the panel, declare a resource for
          it with an <DocLink to="/docs/actions#create-edit">edit form</DocLink>
          . The value then goes straight to your bot, and the audit log hides
          it.
        </p>
      </DocsSection>

      <DocsSection
        id="without-the-sdk"
        intro="Send a signed request every 60 seconds. Send back the ETag of the last answer, and you get an empty 304 when nothing changed."
      >
        <CodeBlock
          language="text"
          label="Request"
          code={`GET /api/v1/bots/{bot_id}/config
If-None-Match: "3f1c0a9be2d47c58"`}
        />
        <CodeBlock
          language="json"
          label="Answer"
          code={`{
  "config_version": 7,
  "values": { "store_open": true, "max_items": 10 }
}`}
        />
        <DocsTable
          head={["Detail", "Value"]}
          widths={["w-51.5", ""]}
          rows={[
            [
              "Version",
              "Goes up by one with each save. 0 means that nobody saved yet",
            ],
            ["ETag", "Send it back exactly as you got it, with the quotes"],
            ["Size", "At most 32 KB for all settings"],
          ]}
        />
      </DocsSection>
    </DocsPage>
  )
}
