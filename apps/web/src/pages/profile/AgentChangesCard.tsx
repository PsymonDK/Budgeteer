import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api } from '../../api/client'
import { qk } from '../../api/queryKeys'
import type { AgentChange } from '../../api/types'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { useFmt } from '../../hooks/useFmt'
import { getApiError } from '../../lib/apiError'
import { primaryBtn } from '../../lib/styles'
import { cardClass } from './cardClass'

const ACTION_LABELS: Record<AgentChange['action'], string> = { ADD: 'Added', UPDATE: 'Changed', DELETE: 'Removed', RESTORE: 'Restored' }
// The title of a payslip, salary, tax card or share already says what it is
const KIND_LABELS: Partial<Record<AgentChange['kind'], string>> = { EXPENSE: ' expense', SAVINGS: ' savings', BONUS: ' bonus', JOB: ' job', PAYMENT: ' payment', PRICE: ' price' }
const UNDO_EFFECT: Record<AgentChange['action'], string> = {
  ADD: 'It moves to the trash, from where you can restore it.',
  UPDATE: 'It gets the values it had before.',
  DELETE: 'It is put back.',
  RESTORE: 'It goes back to the trash.',
}

const undoEffect = ({ kind, action }: AgentChange) => {
  if (action === 'ADD' && kind === 'JOB') return 'The job is deleted. Undo its pay and its share to a household first.'
  if (action === 'ADD' && kind === 'INCOME_SHARE') return 'The job no longer counts in the household.'
  if (kind === 'PRICE') return 'The expense gets its earlier price back, and the added lines go to the trash.'
  if (action === 'RESTORE') return UNDO_EFFECT.RESTORE
  if (kind === 'TAX_CARD') return 'The tax card and all pay calculated from it get the values they had before.'
  if (kind === 'PAY_SETUP') return 'The payslip, tax card and salary get the values they had before. What was added moves to the trash.'
  if (kind === 'PAYMENT' || kind === 'TRANSFER') return 'It gets the status it had before.'
  return UNDO_EFFECT[action]
}

const SHOWN_AT_FIRST = 5

const formatTime = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

/** What AI agents saved with the user's access tokens. Hidden until there is something to show. */
export function AgentChangesCard() {
  const queryClient = useQueryClient()
  const [undoTarget, setUndoTarget] = useState<AgentChange | null>(null)
  const [showAll, setShowAll] = useState(false)

  const { data: changes = [] } = useQuery({
    queryKey: qk.agentChanges(),
    queryFn: async () => (await api.get<AgentChange[]>('/users/me/agent-changes')).data,
  })

  const undoMutation = useMutation({
    mutationFn: (id: string) => api.post(`/users/me/agent-changes/${id}/undo`),
    onSuccess: () => toast.success('Change undone'),
    onError: (err) => toast.error(getApiError(err, 'Failed to undo the change')),
    onSettled: () => {
      setUndoTarget(null)
      // An undo can move any figure in the app
      queryClient.invalidateQueries()
    },
  })

  if (changes.length === 0) return null

  return (
    <div className={cardClass}>
      <h2 className="text-base font-semibold">Changes by agents</h2>
      <p className="text-xs text-gray-500 mt-1 mb-4">The latest changes saved with your access tokens.</p>
      <ul className="space-y-2">
        {(showAll ? changes : changes.slice(0, SHOWN_AT_FIRST)).map((change) => (
          <li key={change.id} className="bg-gray-800 rounded-lg px-4 py-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-medium break-words">
                  {ACTION_LABELS[change.action]}{KIND_LABELS[change.kind]}: {change.title}
                </p>
                <p className="text-xs text-gray-500 mt-0.5">
                  {change.context} · {change.tokenName} · {formatTime(change.savedAt)}
                </p>
              </div>
              {change.undoneAt ? (
                <span className="shrink-0 text-xs text-gray-500">Undone</span>
              ) : (
                <button onClick={() => setUndoTarget(change)} className="shrink-0 text-xs text-gray-400 hover:text-white transition-colors">
                  Undo
                </button>
              )}
            </div>
            <ChangeValues change={change} />
          </li>
        ))}
      </ul>
      {!showAll && changes.length > SHOWN_AT_FIRST && (
        <button onClick={() => setShowAll(true)} className="mt-3 text-xs text-gray-400 hover:text-white transition-colors">
          Show {changes.length - SHOWN_AT_FIRST} older changes
        </button>
      )}

      {undoTarget && (
        <ConfirmDialog
          title="Undo change"
          onClose={() => setUndoTarget(null)}
          onConfirm={() => undoMutation.mutate(undoTarget.id)}
          confirmLabel={undoMutation.isPending ? 'Undoing…' : 'Undo'}
          confirmClassName={primaryBtn}
          pending={undoMutation.isPending}
        >
          <p className="text-sm text-gray-400 mb-4">
            <span className="text-white font-medium">{undoTarget.title}</span>: {undoEffect(undoTarget)}
          </p>
        </ConfirmDialog>
      )}
    </div>
  )
}

function ChangeValues({ change }: { change: AgentChange }) {
  const fmt = useFmt()
  const show = (value: string, currency: string | undefined) => (currency ? fmt(value, currency) : value)
  return (
    <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
      {change.changes.map(({ label, from, to, currency }) => (
        <div key={label} className="contents">
          <dt className="text-gray-500">{label}</dt>
          <dd className="min-w-0 break-words text-gray-300">
            {from !== null && <span className={change.action === 'UPDATE' ? 'text-gray-500 line-through' : ''}>{show(from, currency)}</span>}
            {from !== null && to !== null && ' → '}
            {to !== null ? show(to, currency) : change.action === 'UPDATE' && ' → none'}
          </dd>
        </div>
      ))}
    </dl>
  )
}
