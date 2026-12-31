import { lazy, Suspense } from "react"
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom"

import { Spinner } from "@workspace/ui/components/spinner"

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
const WorkspaceFrame = named(
  () => import("@/components/frame/WorkspaceFrame"),
  "WorkspaceFrame"
)

function FullScreenSpinner() {
  return (
    <div className="flex min-h-svh items-center justify-center">
      <Spinner className="size-7 text-muted-foreground" />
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
          <Route path="/connect/:id?/:step?" element={<ConnectBotPage />} />
          <Route element={<WorkspaceFrame />}>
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
