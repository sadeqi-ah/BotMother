import { Spinner } from "@workspace/ui/components/spinner"

import { useMe } from "@/lib/auth"
import { Login } from "@/pages/Login"
import { BotList } from "@/pages/BotList"

export function App() {
  const me = useMe()

  if (me.isLoading) {
    return (
      <div className="flex min-h-svh items-center justify-center">
        <Spinner />
      </div>
    )
  }

  return me.data ? <BotList /> : <Login />
}
