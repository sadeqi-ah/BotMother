import { Link } from "react-router-dom"

import { Button } from "@workspace/ui/components/button"

import { CodeBlock } from "@/components/Code"
import { Section, SectionHeading } from "@/landing/Section"
import { cloneAndStart, newBot } from "@/lib/snippets"

const steps = [
  {
    title: "Start the panel",
    text: "It opens on http://localhost:8080.",
    code: cloneAndStart,
    language: "shell",
  },
  {
    title: "Register your bot",
    text: "Enter a name and the address the panel should call. You get an id and a secret. The secret is shown once.",
    code: `BOTMOTHER_BOT_ID=paste-the-id-here
BOTMOTHER_SECRET=paste-the-secret-here
BOTMOTHER_PANEL_URL=http://localhost:8080`,
    language: "env",
  },
  {
    title: "Serve the document and activate",
    text: "The panel fetches your schema, tries every table against the bot, and lists what to fix. Then you press Activate.",
    code: newBot,
    language: "go",
  },
] as const

export function InstallSteps() {
  return (
    <Section className="grid grid-cols-1 gap-7 lg:grid-cols-[25rem_minmax(0,1fr)] lg:gap-18">
      <div className="flex flex-col items-start gap-7">
        <SectionHeading title="From clone to your first table">
          Try it on your laptop first. Everything runs in Docker, with no TLS or
          domain to set up.
        </SectionHeading>
        <Button asChild variant="secondary">
          <Link to="/docs/install">Read the install guide</Link>
        </Button>
      </div>
      <ol className="flex min-w-0 flex-col gap-8 md:gap-10">
        {steps.map((step, index) => (
          <li
            key={step.title}
            className="flex min-w-0 gap-2 max-md:flex-col md:gap-5"
          >
            <span
              aria-hidden
              className="type-label flex size-10 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary-soft-foreground"
            >
              {index + 1}
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-4">
              <div className="flex flex-col gap-1 md:pt-1.5">
                <h3 className="type-h4">{step.title}</h3>
                <p className="type-body">{step.text}</p>
              </div>
              <CodeBlock code={step.code} language={step.language} />
            </div>
          </li>
        ))}
      </ol>
    </Section>
  )
}
