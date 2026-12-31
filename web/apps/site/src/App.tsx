import { useEffect, useLayoutEffect, useRef } from "react"
import {
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigationType,
} from "react-router-dom"

import { NotFound } from "@/components/NotFound"
import { SiteFooter } from "@/components/SiteFooter"
import { SiteHeader } from "@/components/SiteHeader"
import { ActionsPage } from "@/docs/ActionsPage"
import { AlertsPage } from "@/docs/AlertsPage"
import { ChartsPage } from "@/docs/ChartsPage"
import { ChatPage } from "@/docs/ChatPage"
import { ConnectPage } from "@/docs/ConnectPage"
import { DocsLayout } from "@/docs/DocsPage"
import { EndpointsPage } from "@/docs/EndpointsPage"
import { EventsPage } from "@/docs/EventsPage"
import { GoSdkPage } from "@/docs/GoSdkPage"
import { InstallPage } from "@/docs/InstallPage"
import { MoveBotPage } from "@/docs/MoveBotPage"
import { RenderersPage } from "@/docs/RenderersPage"
import { RowsPage } from "@/docs/RowsPage"
import { SchemaPage } from "@/docs/SchemaPage"
import { SettingsPage } from "@/docs/SettingsPage"
import { ShopBotPage } from "@/docs/ShopBotPage"
import { SigningPage } from "@/docs/SigningPage"
import { UpgradePage } from "@/docs/UpgradePage"
import { LandingPage } from "@/landing/LandingPage"
import { getMeta } from "@/lib/pages"

export function App() {
  return (
    <>
      <PageChange />
      <SiteHeader />
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/docs" element={<Navigate to="/docs/install" replace />} />
        <Route element={<DocsLayout />}>
          <Route path="/docs/install" element={<InstallPage />} />
          <Route path="/docs/shop-bot" element={<ShopBotPage />} />
          <Route path="/docs/connect" element={<ConnectPage />} />
          <Route path="/docs/schema" element={<SchemaPage />} />
          <Route path="/docs/rows" element={<RowsPage />} />
          <Route path="/docs/actions" element={<ActionsPage />} />
          <Route path="/docs/settings" element={<SettingsPage />} />
          <Route path="/docs/events" element={<EventsPage />} />
          <Route path="/docs/charts" element={<ChartsPage />} />
          <Route path="/docs/chat" element={<ChatPage />} />
          <Route path="/docs/signing" element={<SigningPage />} />
          <Route path="/docs/upgrade" element={<UpgradePage />} />
          <Route path="/docs/move-bot" element={<MoveBotPage />} />
          <Route path="/docs/alerts" element={<AlertsPage />} />
          <Route path="/docs/renderers" element={<RenderersPage />} />
          <Route path="/docs/endpoints" element={<EndpointsPage />} />
          <Route path="/docs/go-sdk" element={<GoSdkPage />} />
        </Route>
        <Route path="*" element={<NotFound />} />
      </Routes>
      <SiteFooter />
    </>
  )
}

// Effects do not run while prerendering, and React warns about layout ones.
const useBrowserLayoutEffect =
  typeof window === "undefined" ? useEffect : useLayoutEffect

/** What a browser does by itself when a link loads a new page. */
function PageChange() {
  const { pathname, hash, key } = useLocation()
  const type = useNavigationType()
  const lastPath = useRef(pathname)

  useEffect(() => {
    document.title = getMeta(pathname).title
  }, [pathname])

  useBrowserLayoutEffect(() => {
    const isSamePage = lastPath.current === pathname
    lastPath.current = pathname
    // Going back restores the old position, and so does a reload.
    if (type === "POP") return
    const target = hash && document.getElementById(hash.slice(1))
    const behavior = isSamePage ? "auto" : "instant"
    if (target) target.scrollIntoView({ behavior })
    else window.scrollTo({ top: 0, behavior })
  }, [pathname, hash, key, type])

  return null
}
