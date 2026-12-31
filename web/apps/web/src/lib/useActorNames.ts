import { useMemo } from "react"
import { useQuery } from "@tanstack/react-query"

import { members } from "@/lib/api"

/** user_id → display name for the active tenant's members. */
export function useActorNames() {
  const q = useQuery({ queryKey: ["members"], queryFn: () => members.list() })
  return useMemo(
    () =>
      new Map(
        (q.data?.members ?? []).map((m) => [m.user_id, m.name || m.email])
      ),
    [q.data]
  )
}
