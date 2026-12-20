import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"

import { api, type Me } from "./api"

// useMe fetches the current session identity. A 401 resolves to null (logged
// out) rather than throwing, so guards can branch cleanly.
export function useMe() {
  return useQuery<Me | null>({
    queryKey: ["me"],
    queryFn: async () => {
      try {
        return await api.get<Me>("/admin/me")
      } catch (e) {
        if (e && typeof e === "object" && "status" in e && (e as { status: number }).status === 401) {
          return null
        }
        throw e
      }
    },
  })
}

export function useLogin() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (creds: { email: string; password: string }) =>
      api.post<Me>("/admin/login", creds),
    onSuccess: (me) => {
      qc.setQueryData(["me"], me)
    },
  })
}

export function useLogout() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => api.post("/admin/logout"),
    onSuccess: () => {
      qc.setQueryData(["me"], null)
      qc.clear()
    },
  })
}

// useCanWrite is false for viewer-role sessions, which gate every mutating UI
// control. The backend enforces the same rule (403); this only hides no-ops.
export function useCanWrite() {
  const me = useMe()
  return me.data != null && me.data.role !== "viewer"
}

// useIsOwner gates member management (owner-only on the backend too).
export function useIsOwner() {
  const me = useMe()
  return me.data?.role === "owner"
}
