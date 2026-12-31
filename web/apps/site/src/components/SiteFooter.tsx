import { Link } from "react-router-dom"

import { BrandLink } from "@/components/Brand"
import { footerGroups } from "@/lib/pages"

export function SiteFooter() {
  return (
    <footer className="mx-auto grid w-full max-w-7xl gap-8 px-5 py-10 md:grid-cols-[1fr_repeat(3,10.5rem)] md:px-6 md:py-16">
      <div className="flex flex-col gap-3.5">
        <BrandLink />
        <p className="type-small text-muted-foreground">
          One home for all your bots.
        </p>
      </div>
      {footerGroups.map((group) => (
        <nav key={group.title} aria-label={group.title}>
          <h2 className="type-small font-bold">{group.title}</h2>
          <ul className="mt-2.5 flex flex-col gap-2.5">
            {group.links.map((link) => (
              <li key={link.to}>
                <Link
                  to={link.to}
                  className="type-small rounded-sm text-muted-foreground outline-offset-2 outline-ring transition-colors duration-150 hover:text-foreground focus-visible:outline-2"
                >
                  {link.title}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      ))}
    </footer>
  )
}
