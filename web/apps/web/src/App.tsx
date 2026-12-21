import { lazy, Suspense } from "react"
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom"

import { useMe } from "@/lib/auth"

// Every page is its own chunk: the first paint only downloads what the current
// route needs (Login for a signed-out user, the workspace for a signed-in one).
const named = <K extends string>(
  load: () => Promise<Record<K, React.ComponentType>>,
  name: K
) => lazy(() => load().then((m) => ({ default: m[name] })))

const Login = named(() => import("@/pages/Login"), "Login")
const BotList = named(() => import("@/pages/BotList"), "BotList")
const BotWorkspace = named(() => import("@/pages/BotWorkspace"), "BotWorkspace")
const ConnectBotPage = named(
  () => import("@/pages/ConnectBotWizard"),
  "ConnectBotPage"
)
const Fleet = named(() => import("@/pages/Fleet"), "Fleet")
const Members = named(() => import("@/pages/Members"), "Members")
const TenantAudit = named(() => import("@/pages/TenantAudit"), "TenantAudit")
const WorkspaceShell = named(
  () => import("@/components/ton/WorkspaceShell"),
  "WorkspaceShell"
)

function FullScreenSpinner() {
  return (
    <div className="ton flex min-h-svh items-center justify-center">
      {/* Bare class, not <TonSpinner>: ui.tsx would pull dialog code into the entry chunk. */}
      <span role="status" aria-label="Loading" className="ton-spinner size-7" />
    </div>
  )
}

export function App() {
  const me = useMe()

  if (me.isLoading) return <FullScreenSpinner />

  if (!me.data) {
    return (
      <Suspense fallback={<FullScreenSpinner />}>
        <Login />
      </Suspense>
    )
  }

  return (
    <BrowserRouter>
      <Suspense fallback={<FullScreenSpinner />}>
        <Routes>
          <Route path="/" element={<BotList />} />
          <Route path="/connect" element={<ConnectBotPage />} />
          <Route element={<WorkspaceShell />}>
            <Route path="/fleet" element={<Fleet />} />
            <Route path="/members" element={<Members />} />
            <Route path="/audit" element={<TenantAudit />} />
          </Route>
          <Route path="/bots/:id" element={<BotWorkspace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  )
}
