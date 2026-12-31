import { Link } from "react-router-dom"

import { Button } from "@workspace/ui/components/button"

import { CodeBlock } from "@/components/Code"
import { Section, SectionHeading } from "@/landing/Section"

export function ShopBot() {
  return (
    <Section>
      <div className="grid grid-cols-1 items-center gap-7 rounded-[28px] bg-card px-5 py-7 md:gap-12 md:p-12 lg:grid-cols-[minmax(0,1fr)_32.5rem]">
        <div className="flex flex-col items-start gap-5">
          <SectionHeading
            title="No bot at hand? Use ours."
            className="max-w-130"
          >
            The repository includes a shop bot with orders, a catalog and demo
            customers. Connect it and see a full panel before you write any
            code.
          </SectionHeading>
          <Button asChild>
            <Link to="/docs/shop-bot">Try the shop bot</Link>
          </Button>
        </div>
        <CodeBlock
          language="shell"
          className="bg-background"
          code={`# Connect a bot with the base URL
# http://shopbot:8082, put the id and
# secret in .env, then:
docker compose --profile shop up -d --build`}
        />
      </div>
    </Section>
  )
}
