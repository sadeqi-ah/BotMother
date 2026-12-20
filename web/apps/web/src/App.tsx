import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom"
import { Spinner } from "@workspace/ui/components/spinner"

import { useMe } from "@/lib/auth"
import { Login } from "@/pages/Login"
import { BotList } from "@/pages/BotList"
import { BotWorkspace } from "@/pages/BotWorkspace"
import { ConnectBotPage } from "@/pages/ConnectBotWizard"
import { Fleet } from "@/pages/Fleet"
import { Members } from "@/pages/Members"
import { TenantAudit } from "@/pages/TenantAudit"
import { WorkspaceShell } from "@/components/ton/WorkspaceShell"

export function App() {
  const me = useMe()

  if (me.isLoading) {
    return (
      <div className="flex min-h-svh items-center justify-center">
        <Spinner />
      </div>
    )
  }

  if (!me.data) {
    return <Login />
  }

  return (
    <BrowserRouter>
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
    </BrowserRouter>
  )
}
