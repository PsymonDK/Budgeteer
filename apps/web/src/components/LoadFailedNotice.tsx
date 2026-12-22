import { useCallback, useSyncExternalStore } from 'react'
import { useQueryClient, type Query } from '@tanstack/react-query'
import { TriangleAlert } from 'lucide-react'

/** On-screen queries that failed and have nothing to show. Queries can opt out with `meta: { optional: true }`. */
const hasFailed = (query: Query) =>
  query.isActive() && query.state.status === 'error' && query.state.data === undefined && !query.meta?.optional

/**
 * Shown at the top of every page when some of its data couldn't be loaded, so a failure
 * doesn't look like an empty budget. Try again repeats only the failed requests.
 */
export function LoadFailedNotice() {
  const queryClient = useQueryClient()
  const cache = queryClient.getQueryCache()
  const subscribe = useCallback((onChange: () => void) => cache.subscribe(onChange), [cache])
  const failed = useSyncExternalStore(subscribe, () => cache.getAll().some(hasFailed))
  if (!failed) return null
  return (
    <div role="alert" className="mb-6 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-red-500/50 bg-gray-900 px-4 py-3 text-sm">
      <TriangleAlert size={18} className="shrink-0 text-red-400" aria-hidden="true" />
      <p className="min-w-0 flex-1 text-gray-200">Some of this page couldn't be loaded, so what you see here may be incomplete. Nothing has been lost.</p>
      <button
        type="button"
        onClick={() => void queryClient.refetchQueries({ predicate: hasFailed })}
        className="rounded-lg border border-gray-700 px-3 py-1.5 font-medium text-gray-100 hover:border-gray-500 transition-colors"
      >
        Try again
      </button>
    </div>
  )
}
