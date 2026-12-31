import { Link } from "react-router-dom"

import { Button } from "@workspace/ui/components/button"

import { AnyLanguage } from "@/landing/AnyLanguage"
import { DocumentStage } from "@/landing/DocumentStage"
import { Features } from "@/landing/Features"
import { InstallSteps } from "@/landing/InstallSteps"
import { ManyBots } from "@/landing/ManyBots"
import { ShopBot } from "@/landing/ShopBot"

export function LandingPage() {
  return (
    <main>
      <div className="mx-auto flex max-w-7xl flex-col items-center gap-4.5 px-5 py-9 text-center md:gap-6 md:px-6 md:pt-18 md:pb-14">
        <h1 className="type-display">
          Your bot describes itself.
          <br />
          You get the admin panel.
        </h1>
        <p className="type-lead max-w-195">
          Each Telegram bot serves one JSON document. BotMother reads it and
          builds the tables, forms, actions and charts. One panel holds all your
          bots, and they keep running on your own servers.
        </p>
        <div className="flex gap-3 max-sm:w-full max-sm:flex-col max-sm:gap-2.5">
          <Button asChild size="lg">
            <Link to="/docs/install">Install the panel</Link>
          </Button>
          <Button asChild size="lg" variant="secondary">
            <Link to="/docs/connect">Connect your bot</Link>
          </Button>
        </div>
      </div>
      <DocumentStage />
      <Features />
      <ManyBots />
      <InstallSteps />
      <AnyLanguage />
      <ShopBot />
    </main>
  )
}
