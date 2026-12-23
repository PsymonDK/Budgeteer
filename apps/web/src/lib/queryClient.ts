import { QueryClient } from '@tanstack/react-query'
import { api } from '../api/client'

/**
 * Data counts as fresh for half a minute, so moving between pages doesn't fetch the same
 * things again. Any change made in the app (below) ends that early.
 */
export const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000 } } })

// After any successful write, everything cached may be out of date: an edited expense moves
// totals, transfers and history. Marking it all stale makes each screen fetch again when it's
// next shown. Screens still invalidate what they show themselves to refresh it right away.
api.interceptors.response.use((response) => {
  const method = response.config.method?.toLowerCase()
  if (method && method !== 'get') void queryClient.invalidateQueries({ refetchType: 'none' })
  return response
})
