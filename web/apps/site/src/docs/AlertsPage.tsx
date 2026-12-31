import { CodeBlock, InlineCode as C } from "@/components/Code"
import { DocLink } from "@/docs/DocLink"
import { DocsPage, DocsSection } from "@/docs/DocsPage"
import { DocsTable } from "@/docs/DocsTable"
import { Note } from "@/docs/Note"

export function AlertsPage() {
  return (
    <DocsPage>
      <DocsSection
        id="set-up"
        intro="Make a separate bot with @BotFather and add it to the chat that should get the alerts. Then put its token and the id of the chat in the panel’s env file."
      >
        <CodeBlock
          language="env"
          code={`TELEGRAM_ALERT_TOKEN=paste-the-token-here
TELEGRAM_ALERT_CHAT_ID=-1001234567890`}
        />
        <p className="type-body">
          To find the id, write a message in the chat that mentions the bot, and
          open <C>{"https://api.telegram.org/bot<token>/getUpdates"}</C>. The id
          of a group is a negative number.
        </p>
        <CodeBlock
          language="shell"
          label="With Docker, in deploy/panel"
          code="docker compose up -d"
        />
        <CodeBlock
          language="shell"
          label="Without Docker"
          code="systemctl restart botmother-panel"
        />
        <p className="type-body">
          Every bot in the panel reports to this one chat. To test it, stop a
          bot and wait two minutes.
        </p>
      </DocsSection>

      <DocsSection id="what">
        <DocsTable
          head={["Alert", "When"]}
          widths={["w-51.5", ""]}
          rows={[
            ["Bot down", "3 checks in a row without an answer"],
            [
              "Bot degraded",
              "3 checks in a row with an error, or with a problem that the bot reports",
            ],
            ["Bot recovered", "The first good check after one of these"],
            ["Node silent", "No heartbeat for 5 minutes"],
            [
              "Daily cap",
              <>
                The bot sent more{" "}
                <DocLink to="/docs/events#limits">events</DocLink> in a day than
                it may
              </>,
            ],
          ]}
        />
        <p className="type-body">
          The panel checks each active bot every 30 seconds. It sends the same
          kind of alert for a bot at most once in 15 minutes. A paused bot sends
          none for its health or its nodes.
        </p>
        <Note variant="info" title="Watch the panel from somewhere else">
          If the panel itself is down, it cannot tell you. Point any uptime
          checker at <C>/healthz</C>.
        </Note>
      </DocsSection>

      <DocsSection
        id="report"
        intro={
          <>
            Your bot may answer while something behind it is broken. Say so, and
            the reasons are in the alert and on the Fleet page.
          </>
        }
      >
        <CodeBlock
          language="go"
          code={`if workers == 0 {
    bot.SetStatus(botsdk.StatusDegraded, "No worker is online")
} else {
    bot.SetStatus(botsdk.StatusOK)
}`}
        />
        <CodeBlock
          language="json"
          label="The same in /health"
          code={`{
  "status": "degraded",
  "version": "1.4.0",
  "uptime_s": 86400,
  "config_version": 7,
  "problems": ["No worker is online"]
}`}
        />
        <p className="type-body">
          Write each problem as a short sentence for a person. The panel shows
          up to 10, with 300 characters each. Keep secrets out.
        </p>
      </DocsSection>

      <DocsSection id="health">
        <DocsTable
          head={["GET /health gives", "The bot is"]}
          widths={["w-66.5", ""]}
          rows={[
            ["No answer in 5 seconds", "Down"],
            [
              "401",
              "Degraded. The bot refuses the signature: check its id, its secret and its clock",
            ],
            ["Any other status than 200", "Degraded"],
            [
              "200",
              <>
                What <C>status</C> says: <C>ok</C>, <C>degraded</C> or{" "}
                <C>down</C>
              </>,
            ],
            ["200 without a known status", "OK"],
          ]}
        />
      </DocsSection>
    </DocsPage>
  )
}
